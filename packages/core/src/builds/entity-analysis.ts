import { AnalyzeDraftConfig } from "../draft/analysis";
import { Role } from "../models/Role";
import {
    PartialBuildDataset,
    FullBuildDataset,
    BuildMatchupData,
} from "../models/build/BuildDataset";
import { ratingToWinrate, winrateToRating } from "../rating/ratings";
import { buildPriorGamesByRiskLevel } from "../risk/risk-level";
import { addStats } from "../stats";

export type EntityAnalysisResult = {
    baseResult: BaseEntityAnalysisResult;
    matchupResult: EntityMatchupsAnalysisResult;
    totalRating: number;
    /** Standard error of `totalRating`, from the games behind each term */
    stdError: number;
};

export type BaseEntityAnalysisResult = {
    rating: number;
    variance: number;
};

export type EntityMatchupAnalysisResult = {
    championKey: string;
    role: Role;
    rating: number;
    wins: number;
    games: number;
};

export type EntityMatchupsAnalysisResult = {
    matchupResults: EntityMatchupAnalysisResult[];
    totalRating: number;
    variance: number;
};

/** d(rating)/d(winrate) at a winrate: ratings are 400·log10 of the odds. */
function ratingSlope(winrate: number) {
    return 400 / (Math.LN10 * winrate * (1 - winrate));
}

/** Sampling variance, in rating units, of a winrate read from `games` games. */
function ratingVariance(winrate: number, games: number) {
    if (!(games > 0) || !(winrate > 0 && winrate < 1)) return 0;
    return (ratingSlope(winrate) ** 2 * winrate * (1 - winrate)) / games;
}

export type EntityStats = {
    wins: number;
    games: number;
};

export type EntityStatsGetter<T> = (
    dataset: PartialBuildDataset,
    entity: T,
) => EntityStats;

export function analyzeEntity<T>(
    partialBuildDataset: PartialBuildDataset,
    fullBuildDataset: FullBuildDataset,
    config: AnalyzeDraftConfig,
    getStats: EntityStatsGetter<T>,
    entity: T,
) {
    // An entity taken this patch can be missing from the 30 days or from a
    // matchup (a new item, or one nobody built there): no games, not a crash
    const statsOrNone: EntityStatsGetter<T> = (dataset, e) =>
        getStats(dataset, e) ?? { wins: 0, games: 0 };

    const baseResult = analyzeBaseEntity(
        partialBuildDataset,
        fullBuildDataset,
        config,
        statsOrNone,
        entity,
    );
    const matchupResult = analyzeEntityMatchups(
        partialBuildDataset,
        fullBuildDataset,
        config,
        statsOrNone,
        entity,
    );

    const totalRating = baseResult.rating + matchupResult.totalRating;
    const stdError = Math.sqrt(baseResult.variance + matchupResult.variance);

    return {
        baseResult,
        matchupResult,
        totalRating,
        stdError: isNaN(stdError) ? 0 : stdError,
    };
}

export function analyzeBaseEntity<T>(
    partialBuildDataset: PartialBuildDataset,
    fullBuildDataset: FullBuildDataset,
    config: AnalyzeDraftConfig,
    getStats: EntityStatsGetter<T>,
    entity: T,
) {
    const priorGames = buildPriorGamesByRiskLevel[config.riskLevel];

    const championWinrate =
        partialBuildDataset.wins / partialBuildDataset.games;

    const previousEntityStats = getStats(fullBuildDataset, entity);
    // Without earlier games the prior is the champion itself
    const previousEntityWinrate =
        previousEntityStats.games > 0
            ? previousEntityStats.wins / previousEntityStats.games
            : championWinrate;
    const currentEntityStats = getStats(partialBuildDataset, entity);

    const entityStats = addStats(currentEntityStats, {
        wins: priorGames * previousEntityWinrate,
        games: priorGames,
    });
    const entityWinrate = entityStats.wins / entityStats.games;
    const entityRating = winrateToRating(entityWinrate);

    const rating = entityRating - winrateToRating(championWinrate);

    // The patch games and the 30 days behind the prior, each weighed as in
    // the estimate; the champion's own winrate rests on far more games
    const { games } = currentEntityStats;
    const p = entityWinrate;
    const previousShare =
        previousEntityStats.games > 0
            ? (priorGames ** 2 *
                  previousEntityWinrate *
                  (1 - previousEntityWinrate)) /
              previousEntityStats.games
            : 0;
    const winrateVariance =
        (games * p * (1 - p) + previousShare) / (games + priorGames) ** 2;
    const variance = ratingSlope(p) ** 2 * winrateVariance;

    return {
        rating,
        variance: isNaN(variance) ? 0 : variance,
    };
}

export function analyzeEntityMatchups<T>(
    partialBuildDataset: PartialBuildDataset,
    fullBuildDataset: FullBuildDataset,
    config: AnalyzeDraftConfig,
    getStats: EntityStatsGetter<T>,
    entity: T,
) {
    const matchupResults = fullBuildDataset.matchups.map((m) =>
        analyzeEntityMatchup(
            partialBuildDataset,
            fullBuildDataset,
            config,
            getStats,
            entity,
            m,
        ),
    );

    const totalRating = matchupResults.reduce(
        (total, r) => total + r.rating,
        0,
    );

    // Each term is its matchup games, shrunk, minus the entity's 30-day
    // rating weighed by the same shrink: that last part is shared by all
    const own = matchupResults.reduce((sum, r) => sum + r.variance, 0);
    const shrinkSum = matchupResults.reduce((sum, r) => sum + r.shrink, 0);
    const championWithEntity = getStats(fullBuildDataset, entity);
    const shared =
        shrinkSum ** 2 *
        ratingVariance(
            championWithEntity.wins / championWithEntity.games,
            championWithEntity.games,
        );

    return {
        matchupResults,
        totalRating,
        variance: own + shared,
    };
}

export function analyzeEntityMatchup<T>(
    _partialBuildDataset: PartialBuildDataset,
    fullBuildDataset: FullBuildDataset,
    config: AnalyzeDraftConfig,
    getStats: EntityStatsGetter<T>,
    entity: T,
    matchup: BuildMatchupData,
) {
    const priorGames = buildPriorGamesByRiskLevel[config.riskLevel];

    // Calculate entity rating
    const championWinrate = fullBuildDataset.wins / fullBuildDataset.games;
    const championWithEntityStats = getStats(fullBuildDataset, entity);
    const championWithEntityWinrate =
        championWithEntityStats.wins / championWithEntityStats.games;

    const entityRating =
        championWithEntityStats.games > 0
            ? winrateToRating(championWithEntityWinrate) -
              winrateToRating(championWinrate)
            : 0;

    // Calculate entity rating in matchup
    const matchupWinrate = matchup.wins / matchup.games;
    const matchupRating = winrateToRating(matchupWinrate);
    const expectedWithEntityMatchupRating = matchupRating + entityRating;
    const expectedWithEntityMatchupWinrate = ratingToWinrate(
        expectedWithEntityMatchupRating,
    );

    const rawMatchupWithEntityStats = getStats(matchup, entity);

    const matchupWithEntityStats = addStats(rawMatchupWithEntityStats, {
        wins: priorGames * expectedWithEntityMatchupWinrate,
        games: priorGames,
    });
    const matchupWithEntityWinrate =
        matchupWithEntityStats.wins / matchupWithEntityStats.games;
    const matchupWithEntityRating = winrateToRating(matchupWithEntityWinrate);
    const entityRatingInMatchup = matchupWithEntityRating - matchupRating;

    // Calculate final rating
    const rating = entityRatingInMatchup - entityRating;

    // The matchup games' own noise, through the same shrink
    const matchupGames = rawMatchupWithEntityStats.games;
    const shrink = matchupGames / (matchupGames + priorGames);
    const variance =
        matchupGames > 0
            ? shrink ** 2 *
              ratingVariance(matchupWithEntityWinrate, matchupGames)
            : 0;

    return {
        championKey: matchup.championKey,
        role: matchup.role,
        rating: isNaN(rating) ? 0 : rating,
        variance: isNaN(variance) ? 0 : variance,
        shrink: isNaN(shrink) ? 0 : shrink,
        games: rawMatchupWithEntityStats.games,
        wins:
            rawMatchupWithEntityStats.games === 0
                ? 0
                : ratingToWinrate(
                      winrateToRating(
                          rawMatchupWithEntityStats.wins /
                              rawMatchupWithEntityStats.games,
                      ) - expectedWithEntityMatchupRating,
                  ) * rawMatchupWithEntityStats.games,
        raw: {
            games: rawMatchupWithEntityStats.games,
            wins: rawMatchupWithEntityStats.wins,
        },
        expected: expectedWithEntityMatchupWinrate,
    };
}
