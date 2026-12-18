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
    const { roleFilter, myRole } = useDraftFilters();
    const { bans } = useDraft();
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

        // Spend the budget on the rows the role filter shows, else, for your
        // team, on the role you play: the table shows every role, but the one
        // you will pick in is what the anticipation is for. The duo's role is
        // out of reach here (its provider is nested below this one), so in
        // blind pick this falls back to the stored preference. Once that role
        // is filled the table only shows your teammates' roles, so every row
        // is a candidate again.
        const mine =
            team === "ally" && !forComps[0].comp.has(myRole())
                ? myRole()
                : undefined;
        const role = roleFilter() ?? mine;
        return anticipateEnemyResponse(
            dataset()!,
            dataset30Days()!,
            suggestions,
            forComps[0].comp,
            againstComps[0].comp,
            draftAnalysisConfig(),
            {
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
            "ally",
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
            "opponent",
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
