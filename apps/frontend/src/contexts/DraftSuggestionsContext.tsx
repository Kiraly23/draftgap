import { JSXElement, createContext, createMemo, useContext } from "solid-js";
import {
    getMarginalizedSuggestions,
    neutralConfig,
    Suggestion,
} from "@draftgap/core/src/draft/suggestions";
import { anticipateEnemyResponse } from "@draftgap/core/src/draft/anticipation";
import { WeightedTeamComp } from "@draftgap/core/src/draft/team-comp";
import { useDraftAnalysis } from "./DraftAnalysisContext";
import { useDataset } from "./DatasetContext";
import { useUser } from "./UserContext";
import { useDraftFilters } from "./DraftFiltersContext";
import { useOwnDuo } from "../hooks/useOwnDuo";
import { useDraft } from "./DraftContext";
import { usePersonal } from "./PersonalContext";
import { personalInputs } from "@draftgap/core/src/draft/advice";
import type { AdviceMode } from "@draftgap/core/src/models/user/Config";
import { step } from "../utils/timings";

export function createDraftSuggestionsContext() {
    const { isLoaded, dataset, dataset30Days } = useDataset();
    const { config } = useUser();
    const { roleFilter, myRole } = useDraftFilters();
    const { bans, ownedChampions } = useDraft();
    const duo = useOwnDuo();
    const playerRole = () => myRole(duo.setup()?.myRole);
    const { draftAnalysisConfig, allyWeightedComps, opponentWeightedComps } =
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
    function scored(mode: AdviceMode) {
        if (!isLoaded()) return [];
        const patch = dataset()!;
        const month = dataset30Days()!;
        const comps = [allyWeightedComps(), opponentWeightedComps()] as const;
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
            getMarginalizedSuggestions(patch, month, ...comps, settings),
        );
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

    return {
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
