import { createSignal, For, Show } from "solid-js";
import { Role, ROLES, displayNameByRole } from "@draftgap/core/src/models/Role";
import {
    STARTER_COUNT,
    WINS_PER_ARENA,
    chanceToReach,
} from "@draftgap/core/src/nuzlocke/nuzlocke";
import { useNuzlocke } from "../../../contexts/NuzlockeContext";
import { useDataset } from "../../../contexts/DatasetContext";
import { useUser } from "../../../contexts/UserContext";
import { championName } from "../../../utils/i18n";
import { ChampionIcon } from "../../icons/ChampionIcon";
import { RoleIcon } from "../../icons/roles/RoleIcon";
import { Button } from "../../common/Button";
import { cn } from "../../../utils/style";
import { formatDay } from "./format";

export function NuzlockeSetup() {
    const { dataset } = useDataset();
    const { config } = useUser();
    const { drawRunStarters, startRun, pastRuns } = useNuzlocke();

    const [role, setRole] = createSignal<Role>(Role.Bottom);
    const [starters, setStarters] = createSignal<string[]>(
        drawRunStarters(Role.Bottom),
    );

    function pickRole(r: Role) {
        setRole(r);
        setStarters(drawRunStarters(r));
    }

    const best = () =>
        pastRuns().reduce<number | undefined>(
            (max, r) => Math.max(max ?? 0, r.peak),
            undefined,
        );

    return (
        <div class="max-w-2xl flex flex-col gap-6 font-body">
            <div>
                <h2 class="text-2xl uppercase font-semibold">Nuzlocke</h2>
                <p class="text-neutral-400 mt-1">
                    Tu ne joues que les champions de ta box. L'app lit tes
                    parties dans l'historique du client et tient la box à jour
                    toute seule.
                </p>
            </div>

            <ul class="flex flex-col gap-2 text-neutral-300">
                <li>
                    <span class="text-white font-medium">Défaite</span> : le
                    champion meurt, tu ne peux plus le jouer.
                </li>
                <li>
                    <span class="text-white font-medium">Victoire</span> : tu
                    captures ton adversaire de lane. Si tu l'as déjà (vivant ou
                    mort), tu prends son support s'il se joue dans ton rôle,
                    sinon rien.
                </li>
                <li>
                    <span class="text-white font-medium">Arène</span> : toutes
                    les {WINS_PER_ARENA} victoires, un rappel pour ressusciter
                    un champion.
                </li>
                <li>
                    <span class="text-white font-medium">Pentakill</span> : une
                    capture libre, le champion de ton choix.
                </li>
                <li>
                    <span class="text-white font-medium">Hors box</span> : une
                    partie avec un autre champion (pick banni, autofill) ne
                    compte pas. Box vide sans rappel : wipe.
                </li>
            </ul>

            <div class="flex flex-col gap-1">
                <span class="text-sm uppercase text-neutral-400">Rôle</span>
                <div class="flex gap-2">
                    <For each={ROLES}>
                        {(r) => (
                            <button
                                type="button"
                                title={displayNameByRole[r]}
                                onClick={() => pickRole(r)}
                                class={cn(
                                    "p-2 rounded-md border transition",
                                    role() === r
                                        ? "border-neutral-300 bg-neutral-800"
                                        : "border-neutral-700 opacity-60 hover:opacity-100",
                                )}
                            >
                                <RoleIcon role={r} class="h-7" />
                            </button>
                        )}
                    </For>
                </div>
            </div>

            <div class="flex flex-col gap-2">
                <span class="text-sm uppercase text-neutral-400">
                    Tes {STARTER_COUNT} starters, tirés parmi les champions
                    courants du rôle{" "}
                    <Show when={starters().length < STARTER_COUNT}>
                        (pas assez de candidats)
                    </Show>
                </span>
                <div class="flex gap-4 items-center">
                    <For each={starters()}>
                        {(key) => (
                            <div class="flex flex-col items-center gap-1 w-24">
                                <ChampionIcon championKey={key} size={64} />
                                <span class="uppercase text-sm text-center">
                                    {championName(
                                        dataset()!.championData[key],
                                        config,
                                    )}
                                </span>
                            </div>
                        )}
                    </For>
                    <Button
                        variant="secondary"
                        class="text-base"
                        onClick={() => setStarters(drawRunStarters(role()))}
                    >
                        Retirer
                    </Button>
                </div>
            </div>

            <p class="text-neutral-500 text-sm">
                À 50 % de victoires, une box de {STARTER_COUNT} a{" "}
                {Math.round(chanceToReach(STARTER_COUNT, 10, 0.5) * 100)} % de
                chances d'atteindre 10 champions avant de se vider, sans compter
                les rappels.
            </p>

            <div>
                <Button
                    disabled={starters().length === 0}
                    onClick={() => startRun(role(), starters())}
                >
                    Lancer la run
                </Button>
            </div>

            <Show when={pastRuns().length}>
                <div class="flex flex-col gap-2">
                    <span class="text-sm uppercase text-neutral-400">
                        Runs passées · record {best()} champions
                    </span>
                    <For each={pastRuns().slice(0, 8)}>
                        {(past) => (
                            <div class="flex items-center gap-3 text-neutral-300">
                                <RoleIcon role={past.role} class="h-5" />
                                <span class="text-neutral-500 w-36">
                                    {formatDay(past.startedAt)} →{" "}
                                    {formatDay(past.endedAt)}
                                </span>
                                <span>
                                    {past.wins}V {past.losses}D
                                </span>
                                <span>box max {past.peak}</span>
                                <span>
                                    {past.arenas} arène
                                    {past.arenas > 1 ? "s" : ""}
                                </span>
                                <span
                                    class={
                                        past.wiped
                                            ? "text-red-400"
                                            : "text-neutral-500"
                                    }
                                >
                                    {past.wiped ? "wipe" : "abandon"}
                                </span>
                            </div>
                        )}
                    </For>
                </div>
            </Show>
        </div>
    );
}
