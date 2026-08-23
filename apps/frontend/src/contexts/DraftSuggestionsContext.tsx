import { JSXElement, createContext, createMemo, useContext } from "solid-js";
import {
    getMarginalizedSuggestions,
    Suggestion,
} from "@draftgap/core/src/draft/suggestions";
import { anticipateEnemyResponse } from "@draftgap/core/src/draft/anticipation";
import { WeightedTeamComp } from "@draftgap/core/src/draft/team-comp";
import { useDraftAnalysis } from "./DraftAnalysisContext";
import { useDataset } from "./DatasetContext";
import { useUser } from "./UserContext";
import { useDraftFilters } from "./DraftFiltersContext";
import { useDraft } from "./DraftContext";

export function createDraftSuggestionsContext() {
    const { isLoaded, dataset, dataset30Days } = useDataset();
    const { config } = useUser();
    const { roleFilter } = useDraftFilters();
    const { bans } = useDraft();
    const { draftAnalysisConfig, allyWeightedComps, opponentWeightedComps } =
        useDraftAnalysis();

    // The anticipation pass runs against a single hypothesis, so it uses the
    // most likely role assignment rather than every alternative.
    const withAnticipation = (
        suggestions: Suggestion[],
        forComps: WeightedTeamComp[],
        againstComps: WeightedTeamComp[],
    ) => {
        if (!config.anticipateEnemyPicks) return suggestions;
        if (forComps.length === 0 || againstComps.length === 0)
            return suggestions;

        const role = roleFilter();
        return anticipateEnemyResponse(
            dataset()!,
            dataset30Days()!,
            suggestions,
            forComps[0].comp,
            againstComps[0].comp,
            draftAnalysisConfig(),
            {
                // Spend the budget on the rows the role filter actually shows
                ...(role === undefined
                    ? {}
                    : { eligible: (s: Suggestion) => s.role === role }),
                bans,
            },
        );
    };

    const allySuggestions = createMemo(() => {
        if (!isLoaded()) return [];

        return withAnticipation(
            getMarginalizedSuggestions(
                dataset()!,
                dataset30Days()!,
                allyWeightedComps(),
                opponentWeightedComps(),
                draftAnalysisConfig(),
            ),
            allyWeightedComps(),
            opponentWeightedComps(),
        );
    });

    const opponentSuggestions = createMemo(() => {
        if (!isLoaded()) return [];

        return withAnticipation(
            getMarginalizedSuggestions(
                dataset()!,
                dataset30Days()!,
                opponentWeightedComps(),
                allyWeightedComps(),
                draftAnalysisConfig(),
            ),
            opponentWeightedComps(),
            allyWeightedComps(),
        );
    });

    return { allySuggestions, opponentSuggestions };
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
