import { For, Show } from "solid-js";
import {
    HISTORY_QUEUES,
    type HistoryQueue,
} from "@draftgap/core/src/draft/personal-history";
import {
    displayNameByTieBreak,
    TieBreak,
} from "@draftgap/core/src/models/user/Config";
import { usePersonal } from "../../contexts/PersonalContext";
import { useUser } from "../../contexts/UserContext";
import { useMedia } from "../../hooks/useMedia";
import { Button } from "../common/Button";
import { ButtonGroup } from "../common/ButtonGroup";
import { UnclaimedData } from "../UnclaimedData";
import { Diagnostic } from "./Diagnostic";
import { Switch } from "../common/Switch";

const QUEUES: { queue: HistoryQueue; label: string }[] = [
    { queue: "solo", label: "Solo/duo classée" },
    { queue: "flex", label: "Flex classée" },
    { queue: "normal", label: "Normales" },
];

export function PersonalStatsSettings() {
    const { isDesktop } = useMedia();
    const { config, setConfig } = useUser();
    const personal = usePersonal();

    const tieBreakOptions = (
        Object.keys(displayNameByTieBreak) as TieBreak[]
    ).map((value) => ({ value, label: displayNameByTieBreak[value] }));

    const gamesIn = (queue: HistoryQueue) =>
        personal
            .history()
            .games.filter((g) =>
                (HISTORY_QUEUES[queue] as readonly number[]).includes(
                    g.queueId,
                ),
            ).length;
    const withoutRole = () =>
        personal.history().games.filter((g) => g.role === undefined).length;
    const located = () => personal.history().games.length - withoutRole();
    const toggle = (queue: HistoryQueue) =>
        setConfig("historyQueues", (queues) =>
            queues.includes(queue)
                ? queues.filter((q) => q !== queue)
                : [...queues, queue],
        );

    return (
        <div>
            <h3 class="text-[16px] font-semibold">Tes résultats</h3>

            <div class="flex flex-col gap-1 mt-2">
                <span class="text-[13px] font-medium">Départage</span>
                <p class="text-neutral-500 font-body mb-1 text-[13px]">
                    Entre des choix proches : l'estimation la plus prudente, le
                    champion que tu connais le mieux à ton rôle, ou celui qui
                    reste à apprendre. Tes favoris et tes champions prioritaires
                    passent devant.
                </p>
                <ButtonGroup
                    options={tieBreakOptions}
                    selected={config.tieBreak}
                    size="sm"
                    onChange={(value: TieBreak) =>
                        setConfig({ tieBreak: value })
                    }
                />
            </div>

            <div class="flex flex-col gap-2 mt-4">
                <span class="text-[13px] font-medium">
                    Ta performance : est-ce que tu gagnes avec ce champion ?
                </span>
                <p class="text-neutral-500 font-body text-[13px]">
                    Seules les files cochées comptent. Tes victoires sont
                    comparées à ce que ton niveau dans la file et la force du
                    champion laissaient attendre ; l'écart, très prudent, change
                    le score. Une partie pèse moitié moins tous les 180 jours.
                    Ajouter les normales aide un peu si tu y joues comme en
                    classée, et dessert un peu sinon.
                </p>
                <For each={QUEUES}>
                    {({ queue, label }) => (
                        <div class="flex items-center justify-between text-[13px]">
                            <span>
                                {label}{" "}
                                <span class="text-neutral-500">
                                    ({gamesIn(queue)})
                                </span>
                            </span>
                            <Switch
                                aria-label={label}
                                checked={config.historyQueues.includes(queue)}
                                onChange={() => toggle(queue)}
                            />
                        </div>
                    )}
                </For>
            </div>

            <div class="flex flex-col gap-2 mt-4">
                <span class="text-[13px] font-medium">
                    Ta familiarité : est-ce que tu connais ce champion ?
                </span>
                <p class="text-neutral-500 font-body text-[13px]">
                    Toutes tes parties sur la Faille comptent, même dans une
                    file décochée, gagnées ou perdues, avec tes points de
                    maîtrise Riot. Elle ne dit pas que tu gagnes et n'ajoute pas
                    de force à un champion : elle évite de trop baisser un
                    champion rare que tu connais, et sert au départage «
                    maîtrise » et « apprentissage ».
                </p>
            </div>
            <p class="text-neutral-400 font-body mt-3 text-[13px]">
                <Show when={personal.stats()}>
                    {(stats) =>
                        `En ce moment : ${stats().used} parties pour la performance, ${located()} pour la familiarité. `
                    }
                </Show>
                Le mode Optimal n'utilise ni l'une ni l'autre. Les bans
                conseillés protègent toujours tes champions, quel que soit le
                mode.
            </p>

            <p class="text-neutral-400 font-body mt-3 text-[13px]">
                <Show
                    when={personal.account()}
                    fallback="Aucun compte vu : ouvre le client League, ton historique sera lu tout seul."
                >
                    {personal.history().games.length} parties enregistrées pour
                    ce compte
                    <Show when={withoutRole()}>
                        , dont {withoutRole()} sans rôle sûr
                    </Show>
                    .{" "}
                    <Show when={personal.history().syncedAt}>
                        {(at) =>
                            `Dernière mise à jour le ${new Date(at()).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}.`
                        }
                    </Show>
                </Show>
            </p>
            <Show when={personal.syncError()}>
                <p class="text-red-400 font-body mt-2 text-[13px]" role="alert">
                    {personal.syncError()}
                </p>
            </Show>

            <Show when={isDesktop && personal.account()}>
                <div class="mt-2">
                    <Button
                        disabled={personal.syncing()}
                        onClick={() => personal.sync()}
                    >
                        {personal.syncing()
                            ? "Mise à jour…"
                            : "Mettre à jour maintenant"}
                    </Button>
                </div>
            </Show>
            <div class="mt-4 empty:hidden">
                <UnclaimedData />
            </div>
            <Diagnostic />
        </div>
    );
}
