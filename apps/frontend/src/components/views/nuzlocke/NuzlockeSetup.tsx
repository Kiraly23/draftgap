import { createSignal, For, Show } from "solid-js";
import { Role, ROLES, displayNameByRole } from "@draftgap/core/src/models/Role";
import {
    BoxSlot,
    NuzlockeMode,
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
import { boxGoal } from "./RunPanel";

export function NuzlockeSetup() {
    const { dataset } = useDataset();
    const { config } = useUser();
    const { drawStarters, startRun, pastRuns } = useNuzlocke();

    const [mode, setMode] = createSignal<NuzlockeMode>("lane");
    const [roles, setRoles] = createSignal<Role[]>([Role.Bottom]);
    const [starters, setStarters] = createSignal<BoxSlot[]>(
        drawStarters("lane", [Role.Bottom]),
    );

    const redraw = () => setStarters(drawStarters(mode(), roles()));

    function pickMode(m: NuzlockeMode) {
        setMode(m);
        redraw();
    }

    /** Roles toggle on and off; a run keeps at least one, in map order. */
    function toggleRole(r: Role) {
        const next = roles().includes(r)
            ? roles().filter((x) => x !== r)
            : [...roles(), r].sort((a, b) => a - b);
        if (next.length === 0) return;
        setRoles(next);
        // Keep what was drawn for the other roles
        setStarters(drawStarters(mode(), next, starters()));
    }

    const startersOf = (role: Role | undefined) =>
        starters().filter((s) => s.role === role);
    const groups = () =>
        mode() === "hardcore" ? [undefined] : (roles() as (Role | undefined)[]);
    const expected = () =>
        mode() === "hardcore" ? STARTER_COUNT : STARTER_COUNT * roles().length;

    const best = () =>
        pastRuns().reduce<number | undefined>(
            (max, r) => Math.max(max ?? 0, r.peak),
            undefined,
        );

    return (
        <div class="max-w-2xl flex flex-col gap-6 font-body">
            <div>
                <h2 class="text-2xl uppercase font-semibold">Nouvelle run</h2>
                <p class="text-neutral-400 mt-1">
                    Tu ne joues que les champions de ta box. L'app lit tes
                    parties dans l'historique du client et tient la box à jour
                    toute seule.
                </p>
            </div>

            <div class="flex gap-2">
                <ModeButton
                    active={mode() === "lane"}
                    onClick={() => pickMode("lane")}
                    title="Par rôle"
                    text="Chaque champion de la box est lié à un rôle. Un ou plusieurs rôles par run."
                />
                <ModeButton
                    active={mode() === "hardcore"}
                    onClick={() => pickMode("hardcore")}
                    title="Hardcore"
                    text="Aucun rôle : tu joues ta box sur la lane qu'on te donne, et tu captures n'importe quel adversaire."
                />
            </div>

            <ul class="flex flex-col gap-2 text-neutral-300">
                <li>
                    <span class="text-white font-medium">Défaite</span> : le
                    champion meurt, tu ne peux plus le jouer.
                </li>
                <Show
                    when={mode() === "lane"}
                    fallback={
                        <li>
                            <span class="text-white font-medium">Victoire</span>{" "}
                            : tu captures un des 5 adversaires, tiré au hasard,
                            quel que soit son rôle. S'il est déjà dans ta box ou
                            mort, le suivant.
                        </li>
                    }
                >
                    <li>
                        <span class="text-white font-medium">Victoire</span> :
                        tu captures ton adversaire de lane pour le rôle que tu
                        as joué. Si tu l'as déjà, tu prends l'autre joueur de sa
                        lane s'il se joue dans ce rôle, sinon rien.
                    </li>
                    <li>
                        <span class="text-white font-medium">Rôle</span> : un
                        champion de ta box ne compte que dans son rôle. Kog'Maw
                        Bottom joué mid, c'est hors box.
                    </li>
                </Show>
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
                    partie avec un autre champion ne compte pas. Box vide sans
                    rappel : wipe.
                </li>
            </ul>

            <Show when={mode() === "lane"}>
                <div class="flex flex-col gap-1">
                    <span class="text-sm uppercase text-neutral-400">
                        Rôles de la run
                    </span>
                    <div class="flex gap-2">
                        <For each={ROLES}>
                            {(r) => (
                                <button
                                    type="button"
                                    title={displayNameByRole[r]}
                                    onClick={() => toggleRole(r)}
                                    class={cn(
                                        "p-2 rounded-md border transition",
                                        roles().includes(r)
                                            ? "border-neutral-300 bg-neutral-800"
                                            : "border-neutral-700 opacity-40 hover:opacity-100",
                                    )}
                                >
                                    <RoleIcon role={r} class="h-7" />
                                </button>
                            )}
                        </For>
                    </div>
                </div>
            </Show>

            <div class="flex flex-col gap-3">
                <span class="text-sm uppercase text-neutral-400">
                    {mode() === "hardcore"
                        ? `Tes ${STARTER_COUNT} starters, tirés parmi tous les champions`
                        : `${STARTER_COUNT} starters par rôle, tirés parmi les champions courants du rôle`}
                    <Show when={starters().length < expected()}>
                        {" "}
                        (pas assez de candidats)
                    </Show>
                </span>
                <For each={groups()}>
                    {(role) => (
                        <div class="flex gap-4 items-center">
                            <Show when={role !== undefined}>
                                <RoleIcon role={role!} class="h-7 shrink-0" />
                            </Show>
                            <For each={startersOf(role)}>
                                {(slot) => (
                                    <div class="flex flex-col items-center gap-1 w-24">
                                        <ChampionIcon
                                            championKey={slot.championKey}
                                            size={56}
                                        />
                                        <span class="uppercase text-sm text-center">
                                            {championName(
                                                dataset()!.championData[
                                                    slot.championKey
                                                ],
                                                config,
                                            )}
                                        </span>
                                    </div>
                                )}
                            </For>
                        </div>
                    )}
                </For>
                <div>
                    <Button
                        variant="secondary"
                        class="text-base"
                        onClick={redraw}
                    >
                        Retirer
                    </Button>
                </div>
            </div>

            <p class="text-neutral-500 text-sm">
                À 50 % de victoires, une box de {expected()} a{" "}
                {Math.round(
                    chanceToReach(expected(), boxGoal(expected()), 0.5) * 100,
                )}{" "}
                % de chances d'atteindre {boxGoal(expected())} champions avant
                de se vider, sans compter les rappels.
            </p>

            <div>
                <Button
                    disabled={starters().length === 0}
                    onClick={() => startRun(mode(), roles(), starters())}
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
                                <span class="flex gap-1 w-28">
                                    <Show
                                        when={past.mode !== "hardcore"}
                                        fallback={
                                            <span class="text-red-400 uppercase text-sm">
                                                Hardcore
                                            </span>
                                        }
                                    >
                                        <For
                                            each={
                                                past.roles ??
                                                (past.role !== undefined
                                                    ? [past.role]
                                                    : [])
                                            }
                                        >
                                            {(r) => (
                                                <RoleIcon
                                                    role={r}
                                                    class="h-5"
                                                />
                                            )}
                                        </For>
                                    </Show>
                                </span>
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

function ModeButton(props: {
    active: boolean;
    onClick: () => void;
    title: string;
    text: string;
}) {
    return (
        <button
            type="button"
            onClick={() => props.onClick()}
            class={cn(
                "flex-1 text-left rounded-md border p-3 transition",
                props.active
                    ? "border-neutral-300 bg-neutral-800"
                    : "border-neutral-700 opacity-60 hover:opacity-100",
            )}
        >
            <div class="uppercase font-semibold">{props.title}</div>
            <div class="text-sm text-neutral-400">{props.text}</div>
        </button>
    );
}
