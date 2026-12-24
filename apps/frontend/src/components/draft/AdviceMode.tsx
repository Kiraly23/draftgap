import { For, Match, Show, Switch } from "solid-js";
import {
    type AdviceFallback,
    personalEffect,
} from "@draftgap/core/src/draft/advice";
import { edgeConfidence } from "@draftgap/core/src/draft/personal-model";
import type { Advice } from "@draftgap/core/src/draft/recommendation";
import type { Suggestion } from "@draftgap/core/src/draft/suggestions";
import type { Role } from "@draftgap/core/src/models/Role";
import type { AdviceMode } from "@draftgap/core/src/models/user/Config";
import { useDataset } from "../../contexts/DatasetContext";
import { useDraftView } from "../../contexts/DraftViewContext";
import { usePersonal } from "../../contexts/PersonalContext";
import { useUser } from "../../contexts/UserContext";
import { championName } from "../../utils/i18n";
import { ButtonGroup } from "../common/ButtonGroup";
import { measure } from "../../utils/timings";

const MODES: { value: AdviceMode; label: string }[] = [
    { value: "optimal", label: "Optimal" },
    { value: "personal", label: "Personnel" },
    { value: "pool", label: "Mon pool" },
];

export function AdviceModePicker() {
    const { config, setConfig } = useUser();
    return (
        <ButtonGroup
            role="group"
            aria-label="Mode de conseil"
            size="sm"
            options={MODES}
            selected={config.adviceMode}
            onChange={(mode: AdviceMode) => {
                measure("mode");
                setConfig("adviceMode", mode);
            }}
        />
    );
}

/** What the mode rests on, or why it could not be followed. */
export function AdviceNotice(props: {
    role: Role;
    outside: boolean;
    fallback?: AdviceFallback;
}) {
    const { config } = useUser();
    const { setCurrentDraftView } = useDraftView();
    const personal = usePersonal();
    const games = () =>
        Object.entries(personal.stats()?.edges ?? {})
            .filter(([key]) => key.endsWith(`:${props.role}`))
            .reduce((sum, [, edge]) => sum + edge.games, 0);
    const record = () =>
        !personal.knows(props.role)
            ? "aucune donnée sur toi à ce rôle"
            : games()
              ? `${games()} partie${games() > 1 ? "s" : ""} de performance à ce rôle`
              : "ta maîtrise seulement, aucune partie comptée à ce rôle";

    return (
        <span class="text-ink-3" role="status">
            <Switch fallback={`Avec ${record()}`}>
                <Match when={config.adviceMode === "optimal"}>
                    La draft seule, sans tes résultats
                </Match>
                <Match when={props.fallback === "unknown"}>
                    Aucune donnée sur toi à ce rôle : calcul Optimal utilisé
                </Match>
                <Match when={props.fallback === "no-pool"}>
                    Aucun pool enregistré à ce rôle.{" "}
                    <button
                        type="button"
                        class="underline hover:text-ink"
                        onClick={() => setCurrentDraftView({ type: "focus" })}
                    >
                        Créer mon pool
                    </button>
                </Match>
                <Match when={props.outside}>
                    Plus aucun champion de « {personal.poolIn(props.role)?.name}{" "}
                    » disponible : voici le meilleur choix hors pool
                </Match>
                <Match when={config.adviceMode === "pool"}>
                    « {personal.poolIn(props.role)?.name} », {record()}
                </Match>
            </Switch>
        </span>
    );
}

const CONFIDENCE = {
    none: "aucune",
    low: "faible",
    medium: "moyenne",
    high: "bonne",
};
const signed = (points: number) => {
    const text = Math.abs(points).toFixed(1).replace(".", ",");
    return text === "0,0" ? "0" : `${points > 0 ? "+" : "−"}${text}`;
};
const percent = (share: number) => `${Math.round(share * 100)} %`;

/** How what is known of you changed the pick, next to the draft alone. */
export function AdviceWhy(props: {
    pick?: Advice;
    optimal?: Advice;
    rows: Suggestion[];
    theory: Suggestion[];
    outside: boolean;
}) {
    const { config } = useUser();
    const { dataset } = useDataset();
    const personal = usePersonal();
    const name = (key: string) => {
        const champion = dataset()?.championData[key];
        return champion ? championName(champion, config) : key;
    };
    const find = (list: Suggestion[], s: Suggestion) =>
        list.find((o) => o.championKey === s.championKey && o.role === s.role);

    const same = () =>
        props.pick?.suggestion.championKey ===
        props.optimal?.suggestion.championKey;
    const compared = () => {
        const picks = [props.optimal, props.pick].flatMap((a) =>
            a ? [a.suggestion] : [],
        );
        return (same() ? picks.slice(1) : picks).flatMap((s) => {
            const mine = find(props.rows, s);
            const theory = find(props.theory, s);
            return mine
                ? [
                      {
                          mine,
                          theory,
                          effect:
                              theory &&
                              personalEffect(
                                  mine,
                                  theory,
                                  personal.stats(),
                                  config.ignoreChampionWinrates
                                      ? 0
                                      : config.weights.champion,
                              ),
                      },
                  ]
                : [];
        });
    };
    const why = () => {
        const pick = props.pick;
        const optimal = props.optimal;
        if (!pick || !optimal) return "";
        if (same()) return "Tes données ne changent pas ce conseil.";
        const chosen = name(pick.suggestion.championKey);
        const other = name(optimal.suggestion.championKey);
        const pool = personal.poolIn(pick.suggestion.role)?.champions ?? [];
        if (
            config.adviceMode === "pool" &&
            !props.outside &&
            pool.length &&
            !pool.includes(optimal.suggestion.championKey)
        )
            return `${other} n'est pas dans ton pool.`;
        const reasons = {
            favourite: `Choix proches : ${chosen} passe devant, c'est un favori ou un prioritaire.`,
            familiar: `Choix proches : ${chosen} passe devant, c'est celui que tu maîtrises le mieux.`,
            learn: `Choix proches : ${chosen} passe devant, pour t'entraîner.`,
            solid: `Choix proches : ${chosen} a le score prudent le plus haut avec tes données.`,
            best: `${chosen} a le meilleur score avec tes données.`,
        };
        return reasons[pick.reason];
    };

    return (
        <Show when={props.pick && props.optimal}>
            <section
                aria-label="Effet de tes données"
                class="flex flex-col gap-2"
            >
                <p class="text-ink-2">
                    <span class="text-ink-3">Draft seule : </span>
                    {name(props.optimal!.suggestion.championKey)}
                    <span class="text-ink-3"> · Avec tes données : </span>
                    {name(props.pick!.suggestion.championKey)}
                    <span class="text-ink-3"> · </span>
                    {why()}
                </p>
                <div class="overflow-x-auto">
                    <table class="w-full min-w-[34rem] text-left text-[12px] tabular-nums">
                        <thead class="text-ink-3">
                            <tr>
                                <th class="font-normal">Champion</th>
                                <th
                                    class="font-normal"
                                    title="Chance de victoire de l'équipe avec ce pick : draft seule, puis avec tes données"
                                >
                                    Victoire estimée
                                </th>
                                <th
                                    class="font-normal"
                                    title="Performance, dans les files cochées seulement : tes victoires sur ce champion à ce rôle, face à ce que ton niveau et la force du champion laissaient attendre"
                                >
                                    Tes résultats
                                </th>
                                <th
                                    class="font-normal"
                                    title="Familiarité, toutes files confondues : ta pratique du champion à ce rôle, en points. Elle dit quelle part de la force d'un champion rare tu gardes"
                                >
                                    Maîtrise
                                </th>
                                <th
                                    class="font-normal"
                                    title="Confiance dans l'écart mesuré entre toi et le résultat attendu"
                                >
                                    Confiance
                                </th>
                            </tr>
                        </thead>
                        <tbody class="text-ink-2">
                            <For each={compared()}>
                                {({ mine, theory, effect }) => (
                                    <tr class="align-top">
                                        <td class="pr-3 text-ink">
                                            {name(mine.championKey)}
                                        </td>
                                        <td class="pr-3">
                                            <Show when={theory}>
                                                {percent(
                                                    theory!.draftResult.winrate,
                                                )}{" "}
                                                →{" "}
                                            </Show>
                                            {percent(mine.draftResult.winrate)}
                                        </td>
                                        <td class="pr-3">
                                            <Show
                                                when={effect?.edge}
                                                fallback="aucune partie comptée"
                                            >
                                                {(edge) => (
                                                    <>
                                                        {percent(
                                                            edge().wins /
                                                                edge().games,
                                                        )}{" "}
                                                        sur {edge().games},
                                                        attendu{" "}
                                                        {percent(
                                                            edge().expected,
                                                        )}{" "}
                                                        ({signed(effect!.results)}{" "}
                                                        pt)
                                                    </>
                                                )}
                                            </Show>
                                        </td>
                                        <td class="pr-3">
                                            {Math.round(
                                                effect?.practice ?? 0,
                                            ).toLocaleString("fr-FR")}
                                            <Show
                                                when={
                                                    Math.abs(
                                                        effect?.kept ?? 0,
                                                    ) >= 0.05
                                                }
                                            >
                                                {" "}
                                                ({signed(effect!.kept)} pt)
                                            </Show>
                                        </td>
                                        <td>
                                            {
                                                CONFIDENCE[
                                                    edgeConfidence(effect?.edge)
                                                ]
                                            }
                                        </td>
                                    </tr>
                                )}
                            </For>
                        </tbody>
                    </table>
                </div>
            </section>
        </Show>
    );
}
