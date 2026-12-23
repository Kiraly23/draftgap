import { createSignal, For, Show } from "solid-js";
import {
    type AdviceFallback,
    adviseMe,
    personalInputs,
} from "@draftgap/core/src/draft/advice";
import { getMarginalizedSuggestions } from "@draftgap/core/src/draft/suggestions";
import { buildPersonalStats } from "@draftgap/core/src/draft/personal-history";
import { displayNameByRole } from "@draftgap/core/src/models/Role";
import type { AdviceMode } from "@draftgap/core/src/models/user/Config";
import {
    getPriorGames,
    resolvePublishedPriorGames,
} from "@draftgap/core/src/risk/risk-level";
import { useDataset } from "../../contexts/DatasetContext";
import { useDraft } from "../../contexts/DraftContext";
import { useDraftAnalysis } from "../../contexts/DraftAnalysisContext";
import { useDraftSuggestions } from "../../contexts/DraftSuggestionsContext";
import { useDuo } from "../../contexts/DuoContext";
import { useFocus } from "../../contexts/FocusContext";
import { useLolClient } from "../../contexts/LolClientContext";
import { usePersonal } from "../../contexts/PersonalContext";
import { useUser } from "../../contexts/UserContext";
import {
    describeHistory,
    reportText,
    type Section,
} from "../../utils/diagnostic";
import { championName } from "../../utils/i18n";
import {
    resetSmoothness,
    smoothness,
    watchSmoothness,
} from "../../utils/smoothness";
import { Button } from "../common/Button";

// From the start: what matters is how the draft went, not this window
watchSmoothness();

const MODES: Record<AdviceMode, string> = {
    optimal: "Optimal",
    personal: "Personnel",
    pool: "Mon pool",
};
const FALLBACKS: Record<AdviceFallback, string> = {
    unknown: "aucune donnée à ce rôle, calcul Optimal utilisé",
    "no-pool": "aucun pool à ce rôle",
};
const RUNS = 5;

/** Runs `compute` a few times: its result, and the middle duration. */
function timed<T>(compute: () => T): [T, string] {
    let result!: T;
    const times = Array.from({ length: RUNS }, () => {
        const start = performance.now();
        result = compute();
        return performance.now() - start;
    }).sort((a, b) => a - b);
    return [result, `${times[RUNS >> 1].toFixed(1).replace(".", ",")} ms`];
}

/**
 * What the app read of you and does with it, to check against the real
 * client. Everything stays on this computer; no name or account id in it.
 */
export function Diagnostic() {
    const { config, isFavourite, favouritePicks } = useUser();
    const { dataset, dataset30Days, isLoaded } = useDataset();
    const { bans, ownedChampions } = useDraft();
    const { allyWeightedComps, opponentWeightedComps, draftAnalysisConfig } =
        useDraftAnalysis();
    const { playerRole } = useDraftSuggestions();
    const { currentSummoner } = useLolClient();
    const { gameLog } = useFocus();
    const duo = useDuo();
    const personal = usePersonal();
    const [report, setReport] = createSignal<Section[]>();
    const [copied, setCopied] = createSignal(false);

    function modes(): Section[] {
        const patch = dataset();
        const month = dataset30Days();
        if (!isLoaded() || !patch || !month) return [];
        const role = playerRole();
        const pool = personal.poolIn(role);
        const [stats, statsTime] = timed(() =>
            buildPersonalStats(
                {
                    patch,
                    month,
                    priors: getPriorGames(
                        config.riskLevel,
                        resolvePublishedPriorGames(month.priorGames),
                    ),
                },
                personal.history(),
                config.historyQueues,
                Date.now(),
            ),
        );
        const rowsIn = (mode: AdviceMode) =>
            getMarginalizedSuggestions(
                patch,
                month,
                allyWeightedComps(),
                opponentWeightedComps(),
                {
                    ...draftAnalysisConfig(),
                    ...personalInputs(mode, stats, pool),
                    playerRole: role,
                },
            ).filter((s) => s.role === role);
        const theory = rowsIn("optimal");
        const times: Section["rows"] = [
            ["Lecture de ton historique", statsTime],
        ];
        const rows = (Object.keys(MODES) as AdviceMode[]).map(
            (mode): [string, string] => {
                const [advice, time] = timed(() =>
                    adviseMe({
                        mode,
                        rows: rowsIn(mode),
                        theory,
                        pool,
                        stats,
                        known: personal.knows(role),
                        rules: {
                            bans: new Set(bans),
                            owned: ownedChampions(),
                            playerRole: role,
                            favourite: isFavourite,
                            objective: config.tieBreak,
                        },
                    }),
                );
                times.push([`Conseil ${MODES[mode]}`, time]);
                const pick = advice.pick?.suggestion;
                const notes = [
                    ...(advice.fallback ? [FALLBACKS[advice.fallback]] : []),
                    ...(advice.outside ? ["hors pool"] : []),
                ];
                return [
                    MODES[mode],
                    pick
                        ? `${championName(patch.championData[pick.championKey], config)}, ${(pick.draftResult.winrate * 100).toFixed(1).replace(".", ",")} %${notes.length ? ` (${notes.join(", ")})` : ""}`
                        : "aucun choix possible (rôle déjà pris ?)",
                ];
            },
        );
        const smooth = smoothness();
        return [
            {
                title: `Les trois modes, draft affichée, ${displayNameByRole[role]}`,
                rows,
            },
            {
                title: "Temps de calcul et fluidité",
                rows: [
                    ...times,
                    [
                        "Blocages de plus de 50 ms",
                        smooth
                            ? `${smooth.freezes}, le plus long ${Math.round(smooth.longest)} ms`
                            : "non mesurable ici",
                    ],
                ],
            },
        ];
    }

    function isolation(): Section {
        const account = personal.account();
        const others = Object.keys(localStorage).filter(
            (key) =>
                key.startsWith("draftgap-history-") &&
                !key.includes("-unreadable") &&
                key !== `draftgap-history-${account}`,
        ).length;
        const owner = duo.setup()?.me?.puuid;
        return {
            title: "Isolation des comptes",
            rows: [
                [
                    "Compte des données affichées",
                    !currentSummoner.puuid
                        ? "client fermé : dernier compte vu"
                        : currentSummoner.puuid === account
                          ? "celui qui est connecté"
                          : "ERREUR : pas celui qui est connecté",
                ],
                ["Autres comptes sur ce PC", `${others}, jamais lus ici`],
                [
                    "Duo",
                    !duo.setup()
                        ? "aucun"
                        : owner === account
                          ? `sur ce compte, ${duo.allGames().length} parties`
                          : "sur un autre compte, ignoré par les conseils",
                ],
                [
                    "Parties de focus de ce compte",
                    `${Object.keys(gameLog()).length}`,
                ],
                ["Favoris de ce compte", `${favouritePicks().size}`],
                [
                    "Anciennes données sans compte",
                    personal.unclaimed()
                        ? "oui, inutilisées"
                        : "aucune en attente",
                ],
            ],
        };
    }

    function run() {
        // Read first: the measures below freeze the page themselves
        const parts = [
            ...describeHistory(personal.history(), personal.stats()),
            isolation(),
            ...modes(),
        ];
        setCopied(false);
        setReport(parts);
    }

    return (
        <section class="mt-4 flex flex-col gap-3" aria-label="Diagnostic">
            <div class="flex flex-wrap items-center gap-2">
                <Button variant="secondary" onClick={run}>
                    {report() ? "Refaire le diagnostic" : "Diagnostic"}
                </Button>
                <Show when={report()}>
                    {(sections) => (
                        <>
                            <Button
                                variant="secondary"
                                onClick={() =>
                                    void navigator.clipboard
                                        .writeText(reportText(sections()))
                                        .then(() => setCopied(true))
                                }
                            >
                                {copied() ? "Copié" : "Copier"}
                            </Button>
                            <Button
                                variant="secondary"
                                onClick={() => {
                                    resetSmoothness();
                                    setReport(undefined);
                                }}
                            >
                                Remettre la fluidité à zéro
                            </Button>
                        </>
                    )}
                </Show>
            </div>
            <Show when={report()}>
                {(sections) => (
                    <div class="flex flex-col gap-4 font-body text-[13px]">
                        <p class="text-neutral-500">
                            Rien n'est envoyé. Le rapport ne contient ni pseudo
                            ni identifiant.
                        </p>
                        <For each={sections()}>
                            {({ title, rows }) => (
                                <div>
                                    <h4 class="font-medium">{title}</h4>
                                    <dl>
                                        <For each={rows}>
                                            {([label, value]) => (
                                                <div class="flex justify-between gap-4 border-b border-neutral-800 py-1">
                                                    <dt class="text-neutral-400">
                                                        {label}
                                                    </dt>
                                                    <dd class="text-right tabular-nums">
                                                        {value}
                                                    </dd>
                                                </div>
                                            )}
                                        </For>
                                    </dl>
                                </div>
                            )}
                        </For>
                    </div>
                )}
            </Show>
        </section>
    );
}
