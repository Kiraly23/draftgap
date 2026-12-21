import { Role } from "../models/Role";
import { Dataset } from "../models/dataset/Dataset";
import { ratingToWinrate } from "../rating/ratings";
import { AnalyzeDraftConfig, analyzeDraft } from "./analysis";
import { getSuggestions, neutralConfig, Suggestion } from "./suggestions";

export type AnticipationOptions = {
    /** How many of your own suggestions to re-evaluate. */
    candidateCount?: number;
    /** How many enemy answers to average over. */
    responseCount?: number;
    /**
     * Restricts which suggestions compete for the `candidateCount` budget —
     * pass the filter the user is looking at (a role, for instance) so the
     * budget is spent on rows they can actually see. The full list is still
     * returned, in its original order.
     */
    eligible?: (suggestion: Suggestion) => boolean;
    /**
     * Champions the enemy cannot answer with. Without this the anticipation
     * credits them with picks that are banned, which overstates how badly your
     * candidate can be punished.
     */
    bans?: Iterable<string>;
};

/**
 * Re-evaluate the best suggestions against what the enemy can still pick.
 *
 * The plain analysis scores a draft as if it were frozen, so a champion that
 * looks great against three enemies can be answered by their last two picks.
 * Here each candidate is locked in, the enemy's own suggestions are computed
 * against it, and the candidate is scored by what remains after they answer.
 *
 * The enemy's answer is averaged over their top `responseCount` picks rather
 * than assuming their single best: they are drafting from their own champion
 * pool, not running this tool. Only the top `candidateCount` suggestions are
 * processed — each one costs a full enemy analysis.
 *
 * The rating model is antisymmetric (analysing a draft from the other side
 * negates it), so the enemy's rating after answering is exactly the negative
 * of yours.
 */
export function anticipateEnemyResponse(
    dataset: Dataset,
    synergyMatchupDataset: Dataset,
    suggestions: Suggestion[],
    allyComp: Map<Role, string>,
    enemyComp: Map<Role, string>,
    config: AnalyzeDraftConfig,
    {
        candidateCount = 30,
        responseCount = 5,
        eligible,
        bans,
    }: AnticipationOptions = {},
): Suggestion[] {
    const banned = new Set(bans ?? []);
    if (suggestions.length === 0) return suggestions;

    // Nothing to anticipate once the enemy team is full
    const enemyHasPicksLeft = enemyComp.size < 5;
    if (!enemyHasPicksLeft) return suggestions;

    const anticipatedByIndex = new Map<number, number>();
    let budget = candidateCount;

    for (let i = 0; i < suggestions.length && budget > 0; i++) {
        const suggestion = suggestions[i];
        if (eligible && !eligible(suggestion)) continue;
        if (banned.has(suggestion.championKey) || allyComp.has(suggestion.role))
            continue;
        budget--;

        const allyAfterPick = new Map(allyComp);
        allyAfterPick.set(suggestion.role, suggestion.championKey);

        // The enemy's picks are theirs: your own record and the discount on
        // picks you would not be a specialist of are about you
        const responses = getSuggestions(
            dataset,
            synergyMatchupDataset,
            enemyComp,
            allyAfterPick,
            neutralConfig(config),
        ).filter((response) => !banned.has(response.championKey));
        if (responses.length === 0) continue;

        const considered = responses.slice(0, responseCount);
        const meanEnemyRating =
            considered.reduce((sum, r) => sum + r.draftResult.totalRating, 0) /
            considered.length;

        // Apply only the change caused by the reply. A neutral enemy pick
        // must leave the player's original adjustment and flex average intact.
        const beforeReply = analyzeDraft(
            dataset, synergyMatchupDataset, allyAfterPick, enemyComp, config,
        ).totalRating;
        const change = -meanEnemyRating - beforeReply;
        anticipatedByIndex.set(
            i, ratingToWinrate(suggestion.draftResult.totalRating + change),
        );
    }

    return suggestions.map((suggestion, i) => {
        const anticipatedWinrate = anticipatedByIndex.get(i);
        return anticipatedWinrate === undefined
            ? suggestion
            : { ...suggestion, anticipatedWinrate };
    });
}
