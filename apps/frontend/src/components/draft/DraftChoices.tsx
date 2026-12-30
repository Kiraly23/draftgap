import { createMemo, For, Show } from "solid-js";
import { compareChoices, resolvePair } from "@draftgap/core/src/draft/choices";
import { expressPlan, type ExpressCard } from "@draftgap/core/src/draft/express";
import { resolveWeights } from "@draftgap/core/src/draft/analysis";
import { championTerm, explainSuggestion } from "@draftgap/core/src/draft/explain";
import type { Advice } from "@draftgap/core/src/draft/recommendation";
import type { Suggestion } from "@draftgap/core/src/draft/suggestions";
import { displayNameByRole } from "@draftgap/core/src/models/Role";
import { useDataset } from "../../contexts/DatasetContext";
import { useDraft } from "../../contexts/DraftContext";
import { useDraftAnalysis } from "../../contexts/DraftAnalysisContext";
import { step } from "../../utils/timings";
import { useDraftSuggestions } from "../../contexts/DraftSuggestionsContext";
import { useUser } from "../../contexts/UserContext";
import { championName } from "../../utils/i18n";
import { Button } from "../common/Button";
import { ChampionIcon } from "../icons/ChampionIcon";

const exposureText = {
    low: "En blind : peu exposé.",
    medium: "En blind : moyennement exposé.",
    high: "En blind : très exposé.",
};

/** Who can answer a pick, and whom it answers. Never part of its score. */
function PickAnswers(props: {
    suggestion: Suggestion;
    /** The reason shown above: who it names is not told twice. */
    reason: string;
}) {
    const { pickAnswers } = useDraftSuggestions();
    const { name } = useChoiceText();
    const list = (keys: string[]) =>
        new Intl.ListFormat("fr", { type: "conjunction" }).format(keys.map(name));
    const lines = createMemo(() => {
        const { championKey, role } = props.suggestion;
        const found = pickAnswers(championKey, role);
        if (!found) return [];
        const clear = found.answers.filter(
            (a) => a.clear && !props.reason.includes(name(a.championKey)),
        );
        const good = clear.filter((a) => a.rating > 0).map((a) => a.championKey);
        const bad = clear.filter((a) => a.rating < 0).map((a) => a.championKey);
        return [
            good.length && `Répond bien à ${list(good)}.`,
            bad.length && `En difficulté contre ${list(bad)}.`,
            found.level && exposureText[found.level],
            found.feared.length &&
                `Réponses à craindre : ${list(found.feared.map((f) => f.championKey))}.`,
        ].filter((line) => !!line);
    });
    return (
        <Show when={lines().length}>
            <p class="text-xs text-ink-2">{lines().join(" ")}</p>
        </Show>
    );
}

type Options = {
    choices: Suggestion[];
    pick: (s: Suggestion) => void;
};

const decimal = (n: number) => n.toFixed(1).replace(".", ",");
const percent = (n: number) => decimal(n * 100) + " %";

function useChoiceText() {
    const { config } = useUser();
    const { dataset } = useDataset();
    const name = (key: string) => {
        const data = dataset()?.championData[key];
        return data ? championName(data, config) : key;
    };

    function tieBreak(decision?: Advice["reason"]) {
        if (decision === "favourite")
            return "Ton favori ou prioritaire le plus solide parmi les choix proches.";
        if (decision === "familiar")
            return "Le champion que tu maîtrises le mieux parmi les choix proches.";
        if (decision === "learn") return "Le moins joué des choix proches, pour t’entraîner.";
        if (decision === "solid") return "Le meilleur score prudent parmi les choix proches.";
    }

    // Pair details refer to the most likely assignment. The comparison
    // below uses all assignments, including the ones hidden in the tooltip.
    function reason(s: Suggestion) {
        const strongest = explainSuggestion(s, { limit: Infinity })
            .map((r) => ({ ...r, score: r.rating * (config.weights?.[r.kind] ?? 1) }))
            .filter((r) => r.games > 0 && Math.abs(r.score) >= 0.05)
            .sort((a, b) => Math.abs(b.score) - Math.abs(a.score))[0];
        if (!strongest) return "Aucun facteur marqué dans cette draft.";
        const positive = strongest.score > 0;
        if (strongest.kind === "champion")
            return positive
                ? "Bonne force individuelle sur ce rôle."
                : "Force individuelle en retrait sur ce rôle.";
        const other = name(strongest.otherChampionKey);
        if (strongest.kind === "duo")
            return positive ? `Bonne synergie avec ${other}.` : `Synergie limitée avec ${other}.`;
        return positive
            ? `Matchup favorable contre ${other}.`
            : `Attention au matchup contre ${other}.`;
    }
    // Express separates a known matchup from a reply that is still possible.
    function summary(
        { suggestion, safety, team, lane }: ExpressCard,
        first: Suggestion,
        decision?: Advice["reason"],
    ) {
        const label =
            safety?.kind === "blind"
                ? "Blind plus sûr"
                : safety
                  ? "Contre-pick"
                  : team
                    ? "Pour la compo"
                    : "Conseil";
        const why: string[] = [];
        const chosen = tieBreak(decision);
        if (chosen) why.push(chosen);
        if (safety?.kind === "blind")
            why.push(`Moins vulnérable aux contres que ${name(first.championKey)}.`);
        if (safety?.kind === "counter") why.push(`Matchup favorable contre ${name(safety.enemy)}.`);
        if (team?.kind === "frontline") why.push("Donne une première ligne à l’équipe.");
        if (team?.kind === "range") why.push("Évite une équipe entièrement au corps à corps.");
        if (team?.kind === "duo") why.push(`Meilleure synergie avec ${name(team.partner)}.`);
        if (team?.kind === "balance") {
            const type = team.damage === "physical" ? "physiques" : "magiques";
            why.push(
                `La part de dégâts ${type} passe de ${Math.round(team.before * 100)} % à ${Math.round(team.after * 100)} %.`,
            );
        }
        const clear = lane?.answers.filter((a) => a.clear);
        const good = clear?.find(
            (a) => a.rating > 0 && (safety?.kind !== "counter" || a.championKey !== safety.enemy),
        );
        const bad = clear?.filter((a) => a.rating < 0).sort((a, b) => a.rating - b.rating)[0];
        const feared = lane?.exposure?.feared[0];
        if (good) why.push(`Répond bien à ${name(good.championKey)}.`);
        if (lane?.level === "low" && !safety) why.push("Peu exposé en blind.");
        const own = championTerm(suggestion);
        if (
            own &&
            own.games > 0 &&
            own.rating > 2 * own.ratingStdError &&
            (config.weights?.champion ?? 1) > 0
        )
            why.push("Bonne performance sur ce rôle.");
        if (!why.length) why.push("Meilleure estimation pour ce rôle.");
        const risk = bad
            ? `En difficulté contre ${name(bad.championKey)}.`
            : feared
              ? `${name(feared.championKey)} reste disponible en contre.`
              : lane?.level === "high"
                ? "Très exposé en blind."
                : undefined;
        return { label, why: why.slice(0, 2).join(" "), risk };
    }
    return { name, reason, summary };
}

const verdictText = {
    only: "Seul choix disponible",
    close: "Choix proches",
    clear: "Avantage net",
    unknown: "Comparaison incertaine",
};

export function ExpressChoices(
    props: Options & {
        reason?: Advice["reason"];
        tied: ReadonlySet<string>;
        /** None of the pool can be picked: these are other champions. */
        outside?: boolean;
        compare: (key: string) => void;
    },
) {
    const { name, summary } = useChoiceText();
    const { dataset } = useDataset();
    const { selection } = useDraft();
    const { pickAnswers } = useDraftSuggestions();
    const { allyWeightedComps, opponentWeightedComps, draftAnalysisConfig } = useDraftAnalysis();
    const buildPlan = () =>
        expressPlan({
            choices: props.choices,
            tied: props.tied,
            read: (s) => pickAnswers(s.championKey, s.role),
            allies: selection.team === "opponent" ? opponentWeightedComps() : allyWeightedComps(),
            dataset: dataset(),
            duos: resolveWeights(draftAnalysisConfig()).duo > 0,
        });
    const plan = createMemo(() => step("choix express", buildPlan));
    return (
        <section aria-label="Choix express" class="space-y-2 pb-4">
            <For each={plan().cards}>
                {(card, index) => {
                    const s = card.suggestion;
                    const text = createMemo(() =>
                        summary(card, props.choices[0] ?? s, index() === 0 ? props.reason : undefined),
                    );
                    return (
                        <div
                            class="rounded-lg border p-3 sm:p-4"
                            classList={{
                                "bg-raised border-neutral-600": index() === 0,
                                "bg-surface border-line": index() !== 0,
                            }}
                        >
                            <div class="flex items-center gap-3">
                                <ChampionIcon
                                    championKey={s.championKey}
                                    size={44}
                                    class="shrink-0 rounded-lg"
                                />
                                <div class="min-w-0 flex-1">
                                    <p class="text-[11px] text-ink-2">
                                        {text().label} · {displayNameByRole[s.role]}
                                        <Show when={index() === 0}>
                                            <span class="text-ink">
                                                {" "}
                                                · {verdictText[plan().verdict]}
                                            </span>
                                        </Show>
                                        <Show when={props.outside}>
                                            <span class="text-yellow-400"> · Hors pool</span>
                                        </Show>
                                    </p>
                                    <h3 class="font-semibold text-base truncate">
                                        {name(s.championKey)}
                                    </h3>
                                </div>
                                <span class="text-base font-semibold tabular-nums">
                                    {Math.round(s.draftResult.winrate * 100)} %
                                </span>
                            </div>
                            <div class="mt-3 flex flex-wrap items-center gap-2">
                                <div class="flex-1 min-w-36 space-y-1">
                                    <p class="text-ink-2">{text().why}</p>
                                    <Show when={text().risk}>
                                        <p class="text-xs text-yellow-400">{text().risk}</p>
                                    </Show>
                                </div>
                                <Show when={index() > 0}>
                                    <Button
                                        variant="transparent"
                                        onClick={() => props.compare(s.championKey)}
                                        aria-label={`Comparer ${name(s.championKey)} au conseil`}
                                    >
                                        Comparer
                                    </Button>
                                </Show>
                                <Button
                                    data-express-pick=""
                                    variant={index() === 0 ? "primary" : "secondary"}
                                    aria-label={`Choisir ${name(s.championKey)}`}
                                    onClick={() => props.pick(s)}
                                >
                                    Choisir
                                </Button>
                            </div>
                        </div>
                    );
                }}
            </For>
            <p class="text-xs text-ink-2">
                Victoire estimée pour l’équipe sélectionnée.{" "}
                <Show when={plan().verdict === "close"}>
                    {plan().cards.length === 1
                        ? "Aucune alternative proche ne se démarque sur la lane ou en équipe."
                        : "Les alternatives gardent un score proche et apportent un avantage précis."}
                </Show>
            </p>
        </section>
    );
}

const factors = [
    ["champion", "Force individuelle"],
    ["duo", "Synergies"],
    ["matchup", "Matchups"],
] as const;

export function ChoiceComparison(
    props: Options & {
        keys?: [string?, string?];
        onChange: (a: string, b: string) => void;
    },
) {
    const { name, reason } = useChoiceText();
    const options = createMemo(() =>
        [...props.choices].sort((a, b) => name(a.championKey).localeCompare(name(b.championKey))),
    );
    const pair = createMemo(() => resolvePair(props.choices, props.keys?.[0], props.keys?.[1]));
    const comparison = createMemo(() => {
        const selected = pair();
        if (selected) return compareChoices(...selected);
    });
    const largest = createMemo(() => {
        const result = comparison();
        return result ? Math.max(0.1, ...factors.map(([key]) => Math.abs(result[key]))) : 1;
    });

    return (
        <Show
            when={pair()}
            fallback={
                <p class="py-4 text-ink-2">
                    Il faut deux champions disponibles sur le même rôle. Essaie un autre filtre.
                </p>
            }
        >
            {(selected) => (
                <section aria-label="Comparaison des champions" class="space-y-3 pb-4">
                    <div class="grid grid-cols-2 gap-2 sm:gap-3">
                        <For each={[0, 1] as const}>
                            {(i) => {
                                const current = () => selected()[i];
                                const key = () => current().championKey;
                                return (
                                    <div class="min-w-0 rounded-lg border border-line bg-surface p-2.5 sm:p-4 flex flex-col gap-3">
                                        <select
                                            class="w-full truncate rounded border border-neutral-700 bg-raised px-1 py-1.5 font-medium"
                                            aria-label={
                                                i === 0 ? "Premier champion" : "Second champion"
                                            }
                                            value={key()}
                                            onChange={(e) => {
                                                const next = e.currentTarget.value;
                                                props.onChange(
                                                    i === 0 ? next : selected()[0].championKey,
                                                    i === 1 ? next : selected()[1].championKey,
                                                );
                                            }}
                                        >
                                            <For each={options()}>
                                                {(s) => (
                                                    <option
                                                        value={s.championKey}
                                                        disabled={
                                                            s.championKey ===
                                                            selected()[1 - i].championKey
                                                        }
                                                        selected={s.championKey === key()}
                                                    >
                                                        {name(s.championKey)}
                                                    </option>
                                                )}
                                            </For>
                                        </select>
                                        <div class="flex flex-wrap gap-2.5 items-center">
                                            <ChampionIcon
                                                championKey={key()}
                                                size={38}
                                                class="rounded-md"
                                            />
                                            <div>
                                                <div class="text-xs text-ink-2">
                                                    {displayNameByRole[current().role]}
                                                </div>
                                                <div class="text-lg font-semibold tabular-nums">
                                                    {percent(current().draftResult.winrate)}
                                                </div>
                                            </div>
                                        </div>
                                        <p class="text-ink-2">{reason(current())}</p>
                                        <div class="flex-1">
                                            <PickAnswers
                                                suggestion={current()}
                                                reason={reason(current())}
                                            />
                                        </div>
                                        <Show when={current().anticipatedWinrate !== undefined}>
                                            <span class="text-xs text-ink-2">
                                                Après réponse ·{" "}
                                                {percent(current().anticipatedWinrate!)}
                                            </span>
                                        </Show>
                                        <Button
                                            variant="secondary"
                                            class="justify-center"
                                            aria-label={`Choisir ${name(key())}`}
                                            onClick={() => props.pick(current())}
                                        >
                                            Choisir
                                        </Button>
                                    </div>
                                );
                            }}
                        </For>
                    </div>
                    <Show
                        when={comparison()}
                        fallback={
                            <p class="text-ink-2">
                                Hypothèses de rôle différentes. La décomposition est indisponible.
                            </p>
                        }
                    >
                        {(result) => (
                            <div class="rounded-lg border border-line bg-surface p-3 sm:p-4">
                                <p class="font-medium mb-1" aria-live="polite">
                                    {result().close ? "Choix proches" : "Avantage estimé"} ·{" "}
                                    {Math.abs(result().gap) < 0.05
                                        ? "moins de 0,1 point d’écart"
                                        : `+${decimal(Math.abs(result().gap))} pt de taux de victoire pour ${name(selected()[result().gap > 0 ? 0 : 1].championKey)}`}
                                </p>
                                <p class="text-xs text-ink-2">
                                    Les barres indiquent l’avantage en points de score pour chaque
                                    facteur.
                                </p>
                                <div class="my-3 flex justify-between gap-3 font-medium">
                                    <span class="truncate text-[#8cb5ff]">
                                        {name(selected()[0].championKey)}
                                    </span>
                                    <span class="truncate text-[#e9ba8a]">
                                        {name(selected()[1].championKey)}
                                    </span>
                                </div>
                                <For each={factors}>
                                    {([key, label]) => {
                                        const delta = () => result()[key];
                                        const width = () =>
                                            Math.abs(delta()) < 0.05
                                                ? "0%"
                                                : (Math.abs(delta()) / largest()) * 100 + "%";
                                        return (
                                            <div class="grid grid-cols-[1fr_auto_1fr] items-center gap-2 py-1.5 text-xs tabular-nums">
                                                <div class="flex gap-2 items-center justify-end">
                                                    <span>
                                                        {delta() >= 0.05
                                                            ? "+" + decimal(delta())
                                                            : ""}
                                                    </span>
                                                    <div class="h-1.5 w-3/5 flex justify-end rounded-full bg-neutral-700">
                                                        <div
                                                            class="bg-[#8cb5ff] rounded-full"
                                                            style={{
                                                                width: delta() > 0 ? width() : 0,
                                                            }}
                                                        />
                                                    </div>
                                                </div>
                                                <span class="w-24 sm:w-32 text-center text-ink-2">
                                                    {label}
                                                </span>
                                                <div class="flex gap-2 items-center">
                                                    <div class="h-1.5 w-3/5 rounded-full bg-neutral-700">
                                                        <div
                                                            class="h-full bg-[#e9ba8a] rounded-full"
                                                            style={{
                                                                width: delta() < 0 ? width() : 0,
                                                            }}
                                                        />
                                                    </div>
                                                    <span>
                                                        {delta() <= -0.05
                                                            ? "+" + decimal(-delta())
                                                            : ""}
                                                    </span>
                                                </div>
                                            </div>
                                        );
                                    }}
                                </For>
                            </div>
                        )}
                    </Show>
                </section>
            )}
        </Show>
    );
}
