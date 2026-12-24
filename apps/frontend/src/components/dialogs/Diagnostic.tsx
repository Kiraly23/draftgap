import { createSignal, For, Show } from "solid-js";
import type { AdviceFallback } from "@draftgap/core/src/draft/advice";
import { displayNameByRole } from "@draftgap/core/src/models/Role";
import type { AdviceMode } from "@draftgap/core/src/models/user/Config";
import { useDataset } from "../../contexts/DatasetContext";
import { useDraft } from "../../contexts/DraftContext";
import { useDraftFilters } from "../../contexts/DraftFiltersContext";
import { useDraftSuggestions } from "../../contexts/DraftSuggestionsContext";
import { useDuo } from "../../contexts/DuoContext";
import { useFocus } from "../../contexts/FocusContext";
import { useLolClient } from "../../contexts/LolClientContext";
import { usePersonal } from "../../contexts/PersonalContext";
import { useUser } from "../../contexts/UserContext";
import { useAdvice } from "../../hooks/useAdvice";
import {
    describeChampions,
    describeHistory,
    describeTimings,
    reportText,
    type Section,
} from "../../utils/diagnostic";
import { championName } from "../../utils/i18n";
import { clearTimings, timings, watched } from "../../utils/timings";
import { Button } from "../common/Button";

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
    const { config, favouritePicks } = useUser();
    const { dataset, isLoaded } = useDataset();
    const { bans, ownedChampions } = useDraft();
    const { roleFilter } = useDraftFilters();
    const { playerRole } = useDraftSuggestions();
    const { ownBox, favouritesOnly, forMe, adviseIn } = useAdvice();
    const { currentSummoner } = useLolClient();
    const { gameLog } = useFocus();
    const duo = useDuo();
    const personal = usePersonal();
    const [report, setReport] = createSignal<Section[]>();
    const [copied, setCopied] = createSignal(false);

    /** Everything that keeps a pick from being advised, as in the draft. */
    function limits(): Section {
        const limitedTo = ownBox();
        const owned = ownedChampions().size;
        return {
            title: "Limites appliquées, les mêmes que dans la draft",
            rows: [
                [
                    "Rôle affiché",
                    roleFilter() === undefined
                        ? "tous"
                        : displayNameByRole[roleFilter()!],
                ],
                ["Favoris seulement", favouritesOnly() ? "oui" : "non"],
                [
                    "Box Nuzlocke",
                    limitedTo
                        ? `${limitedTo.alive.size} champions en vie`
                        : "aucune",
                ],
                ["Champions bannis", `${bans.length}`],
                [
                    "Champions possédés",
                    owned ? `${owned}` : "inconnus, tous permis",
                ],
                [
                    "Réponses adverses anticipées",
                    config.anticipateEnemyPicks ? "oui" : "non",
                ],
            ],
        };
    }

    function modes(): Section[] {
        const patch = dataset();
        if (!isLoaded() || !patch) return [];
        const role = playerRole();
        const nameOf = (key: string) =>
            patch.championData[key]
                ? championName(patch.championData[key], config)
                : key;
        const stats = personal.stats();
        const known = stats ? [describeChampions(stats, role, nameOf)] : [];
        const title = `Les trois modes, draft affichée, ${displayNameByRole[role]}`;
        if (!forMe())
            return [
                ...known,
                {
                    title,
                    rows: [
                        [
                            "Non calculés",
                            "la draft montre un autre choix que le tien : sélectionne ton emplacement et ton rôle",
                        ],
                    ],
                },
            ];
        const times: Section["rows"] = [];
        const rows = (Object.keys(MODES) as AdviceMode[]).map(
            (mode): [string, string] => {
                const [advice, time] = timed(() => adviseIn(mode));
                times.push([`Conseil ${MODES[mode]}`, time]);
                const pick = advice.pick?.suggestion;
                const notes = [
                    ...(advice.fallback ? [FALLBACKS[advice.fallback]] : []),
                    ...(advice.outside ? ["hors pool"] : []),
                ];
                return [
                    MODES[mode],
                    pick
                        ? `${nameOf(pick.championKey)}, ${(pick.draftResult.winrate * 100).toFixed(1).replace(".", ",")} %${notes.length ? ` (${notes.join(", ")})` : ""}`
                        : "aucun choix possible avec ces limites",
                ];
            },
        );
        return [
            ...known,
            limits(),
            { title, rows },
            { title: "Temps de calcul", rows: times },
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
        const parts = [
            ...describeHistory(personal.history(), personal.stats()),
            isolation(),
            ...modes(),
            describeTimings(timings(), watched()),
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
                                    clearTimings();
                                    setReport(undefined);
                                }}
                            >
                                Effacer les mesures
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
