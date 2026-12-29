import { Role, ROLES } from "../models/Role";
import { Dataset } from "../models/dataset/Dataset";
import {
    DraftResult,
    AnalyzeDraftConfig,
    type TermWeights,
    analyzeDraft,
    analyzeChampion,
    analyzeDuo,
    analyzeMatchup,
} from "./analysis";
import {
    matchupPriorGames,
    resolvePriorGames,
    resolveWeights,
} from "./analysis";
import { ratingToWinrate } from "../rating/ratings";
import { ratingErrorToWinrateError } from "../rating/uncertainty";
import { getStats } from "./utils";
import { WeightedTeamComp } from "./team-comp";
import { personalRatingAdjustment, personalShare } from "./personal-stats";
import { rolePickrates, transferableShare } from "./pickrate";

/**
 * Cuts a champion advantage down to the share that carries over. Only an
 * advantage: a rare pick that loses even with its specialists is no better
 * with anyone else.
 */
function keepTransferable<T extends { rating: number; ratingStdError: number }>(
    result: T,
    share: number,
): T {
    if (share >= 1 || result.rating <= 0) return result;
    return {
        ...result,
        rating: result.rating * share,
        ratingStdError: result.ratingStdError * share,
    };
}

/** Candidate contribution conditional on a specific assignment of both teams.
 * The already locked draft is shared and drops out of a paired comparison. */
export type PickEffect = {
    scenario: number;
    weight: number;
    rating: number;
    variance: number;
    /** Weighted candidate-only contributions, before averaging over roles. */
    terms?: TermWeights;
};

export const neutralConfig = (config: AnalyzeDraftConfig): AnalyzeDraftConfig => ({
    ...config,
    personalStats: undefined,
    playerRole: undefined,
    pickrateHalf: 0,
    alwaysSuggest: undefined,
});

export interface Suggestion {
    effects?: PickEffect[];
    championKey: string;
    role: Role;
    draftResult: DraftResult;
    /**
     * Winrate once the enemy has answered with one of their best remaining
     * picks. Only set when the anticipation pass ran over this suggestion.
     */
    anticipatedWinrate?: number;
}

export function getSuggestions(
    dataset: Dataset,
    synergyMatchupDataset: Dataset,
    team: Map<Role, string>,
    enemy: Map<Role, string>,
    config: AnalyzeDraftConfig,
    onlyRole?: Role,
) {
    const remainingRoles = ROLES.filter(
        (role) => (onlyRole === undefined || role === onlyRole) && !team.has(role),
    );
    if (!remainingRoles.length) return [];
    const enemyChampions = new Set(enemy.values());
    const allyChampions = new Set(team.values());
    const priors = resolvePriorGames(config);
    const weights = resolveWeights(config);
    const minPickrate = config.minPickrate ?? 0;
    const pickrateHalf = config.pickrateHalf ?? 0;
    const pickrate = rolePickrates(synergyMatchupDataset);

    // Analyze the current draft once; every candidate shares these terms and
    // only adds its own champion/duo/matchup ratings on top.
    const base = analyzeDraft(
        dataset,
        synergyMatchupDataset,
        team,
        enemy,
        config,
    );

    const teamEntries = Array.from(team.entries());
    const enemyEntries = Array.from(enemy.entries());

    const suggestions: Suggestion[] = [];

    for (const championKey of Object.keys(dataset.championData)) {
        if (enemyChampions.has(championKey) || allyChampions.has(championKey))
            continue;

        for (const role of remainingRoles) {
            const { games } = getStats(synergyMatchupDataset, championKey, role);
            const asked =
                games > 0 &&
                config.playerRole === role &&
                config.alwaysSuggest?.includes(championKey);
            if (!asked && (games / 30) * 7 < config.minGames) continue;
            if (!asked && minPickrate > 0 && pickrate(championKey, role) < minPickrate)
                continue;

            // Applied to the candidate only: this is the champion you would be
            // playing, unlike the rest of the draft.
            const local = config.playerRole === undefined || config.playerRole === role;
            const mine = local ? config.personalStats : undefined;
            const personal = personalRatingAdjustment(mine, championKey, role);

            const championResult = !config.ignoreChampionWinrates
                ? keepTransferable(
                      analyzeChampion(
                          dataset,
                          synergyMatchupDataset,
                          role,
                          championKey,
                          priors.champion,
                      ),
                      // Whoever of your team plays it is not one of its
                      // specialists, unless you know it well yourself. The
                      // enemy's side is scored with neutralConfig, which
                      // turns this off
                      personalShare(
                          mine,
                          championKey,
                          role,
                          transferableShare(
                              pickrate(championKey, role),
                              pickrateHalf,
                          ),
                      ),
                  )
                : undefined;
            const allyChampionRating = championResult
                ? {
                      championResults: [
                          ...base.allyChampionRating.championResults,
                          {
                              ...championResult,
                              rating: championResult.rating + personal.rating,
                          },
                      ],
                      totalRating:
                          base.allyChampionRating.totalRating +
                          championResult.rating +
                          personal.rating,
                      ratingVariance:
                          base.allyChampionRating.ratingVariance +
                          championResult.ratingStdError ** 2 +
                          personal.ratingStdError ** 2,
                  }
                : {
                      ...base.allyChampionRating,
                      totalRating:
                          base.allyChampionRating.totalRating + personal.rating,
                      ratingVariance:
                          base.allyChampionRating.ratingVariance +
                          personal.ratingStdError ** 2,
                  };

            let duoDeltaRating = 0;
            let duoDeltaVariance = 0;
            const duoResults = teamEntries.map(([allyRole, allyChampion]) => {
                // Keep the (roleA < roleB) orientation of analyzeDuos
                const duoResult =
                    allyRole < role
                        ? analyzeDuo(
                              synergyMatchupDataset,
                              allyRole,
                              allyChampion,
                              role,
                              championKey,
                              priors.duo,
                          )
                        : analyzeDuo(
                              synergyMatchupDataset,
                              role,
                              championKey,
                              allyRole,
                              allyChampion,
                              priors.duo,
                          );
                duoDeltaRating += duoResult.rating;
                duoDeltaVariance += duoResult.ratingStdError ** 2;
                return duoResult;
            });
            const allyDuoRating = {
                duoResults: [...base.allyDuoRating.duoResults, ...duoResults],
                totalRating: base.allyDuoRating.totalRating + duoDeltaRating,
                ratingVariance:
                    base.allyDuoRating.ratingVariance + duoDeltaVariance,
            };

            let matchupDeltaRating = 0;
            let matchupDeltaVariance = 0;
            const matchupResults = enemyEntries.map(
                ([enemyRole, enemyChampion]) => {
                    const matchupResult = analyzeMatchup(
                        synergyMatchupDataset,
                        role,
                        championKey,
                        enemyRole,
                        enemyChampion,
                        matchupPriorGames(priors, role, enemyRole),
                    );
                    matchupDeltaRating += matchupResult.rating;
                    matchupDeltaVariance += matchupResult.ratingStdError ** 2;
                    return matchupResult;
                },
            );
            const matchupRating = {
                matchupResults: [
                    ...base.matchupRating.matchupResults,
                    ...matchupResults,
                ],
                totalRating:
                    base.matchupRating.totalRating + matchupDeltaRating,
                ratingVariance:
                    base.matchupRating.ratingVariance + matchupDeltaVariance,
            };

            const totalRating =
                weights.champion *
                    (allyChampionRating.totalRating -
                        base.enemyChampionRating.totalRating) +
                weights.duo *
                    (allyDuoRating.totalRating -
                        base.enemyDuoRating.totalRating) +
                weights.matchup * matchupRating.totalRating;

            const ratingStdError = Math.sqrt(
                weights.champion ** 2 *
                    (allyChampionRating.ratingVariance +
                        base.enemyChampionRating.ratingVariance) +
                    weights.duo ** 2 *
                        (allyDuoRating.ratingVariance +
                            base.enemyDuoRating.ratingVariance) +
                    weights.matchup ** 2 * matchupRating.ratingVariance,
            );
            const winrate = ratingToWinrate(totalRating);

            if (!Number.isFinite(totalRating) || !Number.isFinite(ratingStdError))
                continue;
            const variance =
                weights.champion ** 2 *
                    ((championResult?.ratingStdError ?? 0) ** 2 + personal.ratingStdError ** 2) +
                weights.duo ** 2 * duoDeltaVariance +
                weights.matchup ** 2 * matchupDeltaVariance;
            suggestions.push({
                effects: [{
                    scenario: 0,
                    weight: 1,
                    rating: totalRating - base.totalRating,
                    variance,
                    terms: {
                        champion: weights.champion * ((championResult?.rating ?? 0) + personal.rating),
                        duo: weights.duo * duoDeltaRating,
                        matchup: weights.matchup * matchupDeltaRating,
                    },
                }],
                championKey,
                role,
                draftResult: {
                    allyChampionRating,
                    enemyChampionRating: base.enemyChampionRating,
                    allyDuoRating,
                    enemyDuoRating: base.enemyDuoRating,
                    matchupRating,
                    totalRating,
                    winrate,
                    ratingStdError,
                    winrateStdError: ratingErrorToWinrateError(
                        ratingStdError,
                        winrate,
                    ),
                },
            });
        }
    }

    return suggestions.sort(
        (a, b) => b.draftResult.winrate - a.draftResult.winrate,
    );
}

/**
 * Suggestions averaged over the plausible role assignments of both teams.
 *
 * A candidate is only reachable in the comps where its role is still free, so
 * its expectation is renormalised over those comps — that is exactly the
 * conditional expectation given that the pick is possible.
 *
 * Disagreement between comps is real uncertainty, so it is folded into the
 * standard error through the law of total variance: the total is the mean of
 * the per-comp variances plus the variance of the per-comp means.
 */
export function getMarginalizedSuggestions(
    dataset: Dataset,
    synergyMatchupDataset: Dataset,
    allyComps: WeightedTeamComp[],
    enemyComps: WeightedTeamComp[],
    config: AnalyzeDraftConfig,
    /** A hypothetical next pick only needs the player's role. */
    onlyRole?: Role,
): Suggestion[] {
    if (allyComps.length === 0 || enemyComps.length === 0) return [];
    if (allyComps.length === 1 && enemyComps.length === 1) {
        return getSuggestions(
            dataset,
            synergyMatchupDataset,
            allyComps[0].comp,
            enemyComps[0].comp,
            config,
            onlyRole,
        );
    }

    type Accumulator = {
        weight: number;
        rating: number;
        ratingSquared: number;
        variance: number;
        best: { weight: number; suggestion: Suggestion };
        effects: PickEffect[];
    };
    const accumulators = new Map<string, Accumulator>();

    let scenario = 0;
    for (const ally of allyComps) {
        for (const enemy of enemyComps) {
            const weight = ally.probability * enemy.probability;
            if (weight <= 0) continue;
            scenario++;

            for (const suggestion of getSuggestions(
                dataset,
                synergyMatchupDataset,
                ally.comp,
                enemy.comp,
                config,
                onlyRole,
            )) {
                const key = `${suggestion.championKey}:${suggestion.role}`;
                const rating = suggestion.draftResult.totalRating;
                const accumulator = accumulators.get(key);
                const effect = { ...suggestion.effects![0], scenario, weight };

                if (!accumulator) {
                    accumulators.set(key, {
                        weight,
                        rating: weight * rating,
                        ratingSquared: weight * rating * rating,
                        variance:
                            weight * suggestion.draftResult.ratingStdError ** 2,
                        best: { weight, suggestion },
                        effects: [effect],
                    });
                    continue;
                }

                accumulator.effects.push(effect);
                accumulator.weight += weight;
                accumulator.rating += weight * rating;
                accumulator.ratingSquared += weight * rating * rating;
                accumulator.variance +=
                    weight * suggestion.draftResult.ratingStdError ** 2;
                if (weight > accumulator.best.weight) {
                    accumulator.best = { weight, suggestion };
                }
            }
        }
    }

    const suggestions: Suggestion[] = [];
    for (const accumulator of accumulators.values()) {
        const meanRating = accumulator.rating / accumulator.weight;
        const meanVariance = accumulator.variance / accumulator.weight;
        const betweenCompVariance = Math.max(
            0,
            accumulator.ratingSquared / accumulator.weight -
                meanRating * meanRating,
        );

        const ratingStdError = Math.sqrt(meanVariance + betweenCompVariance);
        const winrate = ratingToWinrate(meanRating);
        const { suggestion } = accumulator.best;

        suggestions.push({
            ...suggestion,
            effects: accumulator.effects,
            // The per-champion breakdown comes from the most likely comp; only
            // the headline rating is averaged across hypotheses.
            draftResult: {
                ...suggestion.draftResult,
                totalRating: meanRating,
                winrate,
                ratingStdError,
                winrateStdError: ratingErrorToWinrateError(
                    ratingStdError,
                    winrate,
                ),
            },
        });
    }

    return suggestions.sort(
        (a, b) => b.draftResult.winrate - a.draftResult.winrate,
    );
}
