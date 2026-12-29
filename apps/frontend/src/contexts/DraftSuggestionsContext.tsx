import { JSXElement, createContext, createMemo, useContext } from "solid-js";
import {
    getMarginalizedSuggestions,
    neutralConfig,
    Suggestion,
} from "@draftgap/core/src/draft/suggestions";
import { anticipateEnemyResponse } from "@draftgap/core/src/draft/anticipation";
import {
    exposureScale,
    laneAnswers,
    lanesOf,
    pickExposure,
} from "@draftgap/core/src/draft/robustness";
import { WeightedTeamComp } from "@draftgap/core/src/draft/team-comp";
import { useDraftAnalysis } from "./DraftAnalysisContext";
import { useDataset } from "./DatasetContext";
import { useUser } from "./UserContext";
import { useDraftFilters } from "./DraftFiltersContext";
import { useOwnDuo } from "../hooks/useOwnDuo";
import { useDraft } from "./DraftContext";
import { usePersonal } from "./PersonalContext";
import { personalInputs } from "@draftgap/core/src/draft/advice";
import type { Role } from "@draftgap/core/src/models/Role";
import type { AdviceMode } from "@draftgap/core/src/models/user/Config";
import { step } from "../utils/timings";

/** How likely an assignment of the enemy roles must be to name your opponent. */
const SURE_ROLES = 0.8;

export function createDraftSuggestionsContext() {
    const { isLoaded, dataset, dataset30Days } = useDataset();
    const { config } = useUser();
    const { roleFilter, myRole } = useDraftFilters();
    const { bans, ownedChampions, selection } = useDraft();
    const duo = useOwnDuo();
    const playerRole = () => myRole(duo.setup()?.myRole);
    const { draftAnalysisConfig, allyWeightedComps, opponentWeightedComps, opponentsWith } =
        useDraftAnalysis();

    // The anticipation pass runs against a single hypothesis, so it uses the
    // most likely role assignment rather than every alternative.
    const withAnticipation = (
        suggestions: Suggestion[],
        forComps: WeightedTeamComp[],
        againstComps: WeightedTeamComp[],
        team: "ally" | "opponent",
    ) => {
        if (!config.anticipateEnemyPicks) return suggestions;
        if (forComps.length === 0 || againstComps.length === 0)
            return suggestions;

        // A role filter changes the view, never the player whose history we use.
        const mine =
            team === "ally" && !forComps[0].comp.has(playerRole())
                ? playerRole()
                : undefined;
        const owned = ownedChampions();
        const role = roleFilter() ?? mine;
        return anticipateEnemyResponse(
            dataset()!,
            dataset30Days()!,
            suggestions,
            forComps[0].comp,
            againstComps[0].comp,
            neutralConfig(draftAnalysisConfig()),
            {
                eligible: (s) =>
                    (role === undefined || s.role === role) &&
                    (team !== "ally" || s.role !== playerRole() ||
                        !owned.size || owned.has(s.championKey)),
                bans,
            },
        );
    };

    const { poolIn, stats } = usePersonal();
    /** Your team's picks from the draft alone, whatever is known of you. */
    const theorySuggestions = createMemo(() => scored("optimal"));

    /** Your team's picks as a mode scores them, before any anticipation. */
    function scored(mode: AdviceMode, against?: WeightedTeamComp[], onlyRole?: Role) {
        if (!isLoaded()) return [];
        const patch = dataset()!;
        const month = dataset30Days()!;
        const comps = [allyWeightedComps(), against ?? opponentWeightedComps()] as const;
        const settings = {
            ...draftAnalysisConfig(),
            ...personalInputs(
                mode,
                // Not read in Optimal: nothing to redo as your games come in
                mode === "optimal" ? undefined : stats(),
                poolIn(playerRole()),
            ),
            playerRole: playerRole(),
        };
        return step("calcul des suggestions", () =>
            getMarginalizedSuggestions(patch, month, ...comps, settings, onlyRole),
        );
    }
    /** Re-score both sides of the advice comparison in the hypothetical draft. */
    function ifTaken(key: string, mode: AdviceMode) {
        const opponents = opponentsWith(key);
        if (!opponents.length) return;
        const role = playerRole();
        const theory = scored("optimal", opponents, role);
        const rows = mode === "optimal" ? theory : scored(mode, opponents, role);
        return { rows, theory };
    }
    /** The table's rows in a mode, chosen or not: the diagnostic asks for all. */
    const suggestionsIn = (mode: AdviceMode) =>
        step("calcul des suggestions", () =>
            withAnticipation(
                scored(mode),
                allyWeightedComps(),
                opponentWeightedComps(),
                "ally",
            ),
        );
    const allySuggestions = createMemo(() => suggestionsIn(config.adviceMode));

    const opponentSuggestions = createMemo(() => {
        if (!isLoaded()) return [];

        return step("calcul des suggestions", () =>
            withAnticipation(
                getMarginalizedSuggestions(
                    dataset()!,
                    dataset30Days()!,
                    opponentWeightedComps(),
                    allyWeightedComps(),
                    neutralConfig(draftAnalysisConfig()),
                ),
                opponentWeightedComps(),
                allyWeightedComps(),
                "opponent",
            ),
        );
    });

    const exposureWord = createMemo(() => {
        const month = dataset30Days();
        return month && exposureScale(month, draftAnalysisConfig());
    });
    /**
     * How a pick of the selected team can be answered, and how it answers
     * those already there. Told next to its score, never part of it.
     */
    function pickAnswers(championKey: string, role: Role) {
        const month = dataset30Days();
        if (!month) return;
        const mine = selection.team !== "opponent";
        const comps = [allyWeightedComps(), opponentWeightedComps()];
        const [ours, theirs] = mine ? comps : comps.reverse();
        const settings = draftAnalysisConfig();
        const exposure = pickExposure(
            month,
            championKey,
            role,
            ours,
            theirs,
            settings,
            bans,
        );
        // A doubtful role is no reason to say who you face
        const sure = theirs.find((c) => c.probability >= SURE_ROLES);
        const blind =
            !!exposure?.from.length &&
            exposure.from.length === lanesOf(role).length &&
            theirs.every(({ comp }) => lanesOf(role).every((r) => !comp.has(r)));
        return {
            // With the bans: once its counters are out, a pick is less exposed
            level: blind
                ? exposureWord()?.(championKey, role, exposure)
                : undefined,
            feared: exposure?.feared ?? [],
            answers: sure
                ? laneAnswers(month, championKey, role, sure.comp, settings)
                : [],
        };
    }

    return {
        pickAnswers,
        ifTaken,
        allySuggestions,
        suggestionsIn,
        theorySuggestions,
        opponentSuggestions,
        playerRole,
    };
}

export const DraftSuggestionsContext =
    createContext<ReturnType<typeof createDraftSuggestionsContext>>();

export function DraftSuggestionsProvider(props: { children: JSXElement }) {
    return (
        <DraftSuggestionsContext.Provider
            value={createDraftSuggestionsContext()}
        >
            {props.children}
        </DraftSuggestionsContext.Provider>
    );
}

export function useDraftSuggestions() {
    const useCtx = useContext(DraftSuggestionsContext);
    if (!useCtx) throw new Error("No DraftSuggestionsContext found");

    return useCtx;
}
