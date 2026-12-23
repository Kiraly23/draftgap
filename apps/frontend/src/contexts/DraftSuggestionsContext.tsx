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
import { useDuo } from "./DuoContext";
import { useDraft } from "./DraftContext";
import { usePersonal } from "./PersonalContext";

export function createDraftSuggestionsContext() {
    const { isLoaded, dataset, dataset30Days } = useDataset();
    const { config } = useUser();
    const { roleFilter, myRole } = useDraftFilters();
    const { bans, ownedChampions } = useDraft();
    const duo = useDuo();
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

    const { poolIn } = usePersonal();
    /** What you ask for by name is not left out for being rarely played. */
    const alwaysSuggest = () =>
        config.adviceMode === "pool"
            ? poolIn(playerRole())?.champions
            : undefined;

    /** Your team's picks from the draft alone, whatever is known of you. */
    const theorySuggestions = createMemo(() =>
        isLoaded()
            ? getMarginalizedSuggestions(
                  dataset()!,
                  dataset30Days()!,
                  allyWeightedComps(),
                  opponentWeightedComps(),
                  {
                      ...draftAnalysisConfig(),
                      personalStats: undefined,
                      playerRole: playerRole(),
                  },
              )
            : [],
    );

    const allySuggestions = createMemo(() => {
        if (!isLoaded()) return [];

        return withAnticipation(
            getMarginalizedSuggestions(
                dataset()!,
                dataset30Days()!,
                allyWeightedComps(),
                opponentWeightedComps(),
                {
                    ...draftAnalysisConfig(),
                    playerRole: playerRole(),
                    alwaysSuggest: alwaysSuggest(),
                },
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
                neutralConfig(draftAnalysisConfig()),
            ),
            opponentWeightedComps(),
            allyWeightedComps(),
            "opponent",
        );
    });

    return {
        allySuggestions,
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
