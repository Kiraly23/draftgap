import { defaultChampionRoleData } from "../models/dataset/ChampionRoleData";
import { Dataset } from "../models/dataset/Dataset";
import { Role } from "../models/Role";
import { winrateToRating, ratingToWinrate } from "../rating/ratings";
import {
    ratingStandardError,
    ratingErrorToWinrateError,
} from "../rating/uncertainty";
import {
    RiskLevel,
    getPriorGames,
    PriorGames,
    PublishedPriorGames,
    resolvePublishedPriorGames,
} from "../risk/risk-level";
import { addStats, averageStats } from "../stats";
import { getStats } from "./utils";
import { WeightedTeamComp } from "./team-comp";
import { PersonalStats } from "./personal-stats";

export type DraftResult = {
    allyChampionRating: AnalyzeChampionsResult;
    enemyChampionRating: AnalyzeChampionsResult;
    allyDuoRating: AnalyzeDuosResult;
    enemyDuoRating: AnalyzeDuosResult;
    matchupRating: AnalyzeMatchupsResult;

    totalRating: number;
    winrate: number;

    /** Sampling noise of totalRating, in rating points. */
    ratingStdError: number;
    /** The same noise expressed in winrate, e.g. 0.012 for +/- 1.2 points. */
    winrateStdError: number;
};

/**
 * Per-block coefficients on the three kinds of effect. Each block is summed as
 * if its terms were independent, which overstates it whenever they overlap — a
 * champion strong against melee scores separately against every melee. The
 * right correction differs by block, so there is one coefficient each; 1 keeps
 * the plain sum. Fit them with the backtest rather than guessing.
 */
export type TermWeights = {
    champion: number;
    duo: number;
    matchup: number;
};

export const DEFAULT_TERM_WEIGHTS: TermWeights = {
    champion: 1,
    duo: 1,
    matchup: 1,
};

export interface AnalyzeDraftConfig {
    ignoreChampionWinrates: boolean;
    riskLevel: RiskLevel;
    minGames: number;
    /**
     * Leaves out the picks made in fewer than this share of a role's games,
     * from 0 to 1. Absent or 0 keeps them all.
     */
    minPickrate?: number;
    /**
     * For the pick being suggested, the pickrate at which only half of its
     * champion advantage is kept (see `transferableShare`). Absent or 0
     * keeps all of it.
     */
    pickrateHalf?: number;
    weights?: Partial<TermWeights>;
    /**
     * Overrides the reference prior strengths before the risk level scales
     * them. The defaults are derived from the dataset, so this exists to
     * re-derive or backtest them, not for day-to-day use.
     */
    priorGames?: PublishedPriorGames;
    /**
     * Your own results, applied only to the champion being suggested — the
     * question is how *you* would do on it, not how your locked-in teammates do.
     */
    personalStats?: PersonalStats;
}

export const resolveWeights = (config: AnalyzeDraftConfig): TermWeights => ({
    ...DEFAULT_TERM_WEIGHTS,
    ...config.weights,
});

export const resolvePriorGames = (config: AnalyzeDraftConfig): PriorGames =>
    getPriorGames(
        config.riskLevel,
        resolvePublishedPriorGames(config.priorGames),
    );

const emptyChampionsResult = (): AnalyzeChampionsResult => ({
    championResults: [],
    totalRating: 0,
    ratingVariance: 0,
});

export function analyzeDraft(
    dataset: Dataset,
    fullDataset: Dataset,
    team: Map<Role, string>,
    enemy: Map<Role, string>,
    config: AnalyzeDraftConfig,
): DraftResult {
    const priors = resolvePriorGames(config);
    const weights = resolveWeights(config);

    const allyChampionRating = !config.ignoreChampionWinrates
        ? analyzeChampions(dataset, fullDataset, team, priors.champion)
        : emptyChampionsResult();
    const enemyChampionRating = !config.ignoreChampionWinrates
        ? analyzeChampions(dataset, fullDataset, enemy, priors.champion)
        : emptyChampionsResult();

    const allyDuoRating = analyzeDuos(fullDataset, team, priors.duo);
    const enemyDuoRating = analyzeDuos(fullDataset, enemy, priors.duo);
    const matchupRating = analyzeMatchups(fullDataset, team, enemy, priors);

    const totalRating =
        weights.champion *
            (allyChampionRating.totalRating - enemyChampionRating.totalRating) +
        weights.duo * (allyDuoRating.totalRating - enemyDuoRating.totalRating) +
        weights.matchup * matchupRating.totalRating;

    const winrate = ratingToWinrate(totalRating);

    const ratingStdError = Math.sqrt(
        weights.champion ** 2 *
            (allyChampionRating.ratingVariance +
                enemyChampionRating.ratingVariance) +
            weights.duo ** 2 *
                (allyDuoRating.ratingVariance + enemyDuoRating.ratingVariance) +
            weights.matchup ** 2 * matchupRating.ratingVariance,
    );

    return {
        allyChampionRating,
        enemyChampionRating,
        allyDuoRating,
        enemyDuoRating,
        matchupRating,
        totalRating,
        winrate,
        ratingStdError,
        winrateStdError: ratingErrorToWinrateError(ratingStdError, winrate),
    };
}

/**
 * analyzeDraft averaged over the plausible role assignments of both teams.
 * The per-champion breakdown is taken from the most likely assignment; only the
 * headline rating is averaged, with the disagreement between assignments folded
 * into the standard error (law of total variance).
 */
export function analyzeDraftMarginalized(
    dataset: Dataset,
    fullDataset: Dataset,
    allyComps: WeightedTeamComp[],
    enemyComps: WeightedTeamComp[],
    config: AnalyzeDraftConfig,
): DraftResult | undefined {
    if (allyComps.length === 0 || enemyComps.length === 0) return undefined;

    let weight = 0;
    let ratingSum = 0;
    let ratingSquaredSum = 0;
    let varianceSum = 0;
    let best: { weight: number; result: DraftResult } | undefined;

    for (const ally of allyComps) {
        for (const enemy of enemyComps) {
            const comboWeight = ally.probability * enemy.probability;
            if (comboWeight <= 0) continue;

            const result = analyzeDraft(
                dataset,
                fullDataset,
                ally.comp,
                enemy.comp,
                config,
            );

            weight += comboWeight;
            ratingSum += comboWeight * result.totalRating;
            ratingSquaredSum +=
                comboWeight * result.totalRating * result.totalRating;
            varianceSum += comboWeight * result.ratingStdError ** 2;
            if (!best || comboWeight > best.weight) {
                best = { weight: comboWeight, result };
            }
        }
    }

    if (!best || weight <= 0) return undefined;

    const meanRating = ratingSum / weight;
    const betweenCompVariance = Math.max(
        0,
        ratingSquaredSum / weight - meanRating * meanRating,
    );
    const ratingStdError = Math.sqrt(
        varianceSum / weight + betweenCompVariance,
    );
    const winrate = ratingToWinrate(meanRating);

    return {
        ...best.result,
        totalRating: meanRating,
        winrate,
        ratingStdError,
        winrateStdError: ratingErrorToWinrateError(ratingStdError, winrate),
    };
}

export type AnalyzeChampionResult = {
    role: Role;
    championKey: string;
    rating: number;
    wins: number;
    games: number;
    ratingStdError: number;
};

export type AnalyzeChampionsResult = {
    championResults: AnalyzeChampionResult[];
    totalRating: number;
    ratingVariance: number;
};

export function analyzeChampions(
    dataset: Dataset,
    synergyMatchupDataset: Dataset,
    team: Map<Role, string>,
    priorGames: number,
): AnalyzeChampionsResult {
    const championResults: AnalyzeChampionResult[] = [];
    let totalRating = 0;
    let ratingVariance = 0;

    for (const [role, championKey] of team) {
        const championResult = analyzeChampion(
            dataset,
            synergyMatchupDataset,
            role,
            championKey,
            priorGames,
        );

        championResults.push(championResult);
        totalRating += championResult.rating;
        ratingVariance += championResult.ratingStdError ** 2;
    }

    return {
        championResults,
        totalRating,
        ratingVariance,
    };
}

/**
 * How much the 30-day window is worth for a champion changed in this patch.
 *
 * The prior here is not a shrink towards the average, it is the champion's own
 * 30-day winrate — so for a champion that was just buffed or nerfed, it
 * describes a champion that no longer exists. Zero would be the principled
 * answer, but early in a patch the current sample is thin and would swing
 * wildly, so a quarter still anchors it while letting the new data take over
 * quickly. Worth fitting with the backtest rather than trusting as it stands.
 */
const CHANGED_CHAMPION_PRIOR_SCALE = 0.25;

export function analyzeChampion(
    dataset: Dataset,
    fullDataset: Dataset,
    role: Role,
    championKey: string,
    priorGames: number,
) {
    // Get stats for this patch
    const championData = dataset.championData[championKey];
    const roleData = championData.statsByRole[role];

    if (championData.attributes?.changedThisPatch) {
        priorGames *= CHANGED_CHAMPION_PRIOR_SCALE;
    }

    // Get stats for the full dataset (30days)
    const fullChampionData = fullDataset.championData[championKey] ?? {
        ...championData,
        statsByRole: {
            0: defaultChampionRoleData(),
            1: defaultChampionRoleData(),
            2: defaultChampionRoleData(),
            3: defaultChampionRoleData(),
            4: defaultChampionRoleData(),
        },
    };
    const fullChampionRoleData = fullChampionData.statsByRole[role];
    const fullChampionRoleWinrate =
        fullChampionRoleData.games === 0
            ? 0.5
            : fullChampionRoleData.wins / fullChampionRoleData.games;

    const stats = addStats(
        {
            wins: roleData.wins,
            games: roleData.games,
        },
        // Scale prior stats by winrate of expected rating, as we expect the champion to have a similar winrate to the expected rating
        // We estimate the expected rating to be the rank winrate
        {
            wins: priorGames * fullChampionRoleWinrate,
            games: priorGames,
        },
        // TOOD: if 30 days has no games, add other prior games
    );

    const winrate = stats.wins / stats.games;
    const rating = winrateToRating(winrate);

    return {
        role,
        championKey,
        rating,
        wins: roleData.wins,
        games: roleData.games,
        ratingStdError: ratingStandardError(
            roleData.games,
            priorGames,
            winrate,
        ),
    };
}

export type AnalyzeDuoResult = {
    roleA: Role;
    championKeyA: string;
    roleB: Role;
    championKeyB: string;
    rating: number;
    wins: number;
    games: number;
    ratingStdError: number;
};

export type AnalyzeDuosResult = {
    duoResults: AnalyzeDuoResult[];
    totalRating: number;
    ratingVariance: number;
};

export function analyzeDuo(
    dataset: Dataset,
    roleA: Role,
    championKeyA: string,
    roleB: Role,
    championKeyB: string,
    priorGames: number,
): AnalyzeDuoResult {
    const roleStats = getStats(dataset, championKeyA, roleA);
    const champion2RoleStats = getStats(dataset, championKeyB, roleB);
    const expectedRating =
        winrateToRating(
            roleStats.games === 0 ? 0.5 : roleStats.wins / roleStats.games,
        ) +
        winrateToRating(
            champion2RoleStats.games === 0
                ? 0.5
                : champion2RoleStats.wins / champion2RoleStats.games,
        );
    const expectedWinrate = ratingToWinrate(expectedRating);

    const duoStats = getStats(
        dataset,
        championKeyA,
        roleA,
        "duo",
        roleB,
        championKeyB,
    );
    const champion2DuoStats = getStats(
        dataset,
        championKeyB,
        roleB,
        "duo",
        roleA,
        championKeyA,
    );
    const combinedStats = averageStats(duoStats, champion2DuoStats);

    const adjustedStats = addStats(combinedStats, {
        wins: priorGames * expectedWinrate,
        games: priorGames,
    });
    const winrate = adjustedStats.wins / adjustedStats.games;

    const actualRating = winrateToRating(winrate);
    const rating = actualRating - expectedRating;

    return {
        roleA,
        championKeyA,
        roleB,
        championKeyB,
        rating,
        wins:
            ratingToWinrate(
                winrateToRating(combinedStats.wins / combinedStats.games) -
                    expectedRating,
            ) * combinedStats.games,
        games: combinedStats.games,
        ratingStdError: ratingStandardError(
            combinedStats.games,
            priorGames,
            winrate,
        ),
    };
}

export function analyzeDuos(
    dataset: Dataset,
    team: Map<Role, string>,
    priorGames: number,
): AnalyzeDuosResult {
    const teamEntries = Array.from(team.entries()).sort((a, b) => a[0] - b[0]);

    const duoResults: AnalyzeDuoResult[] = [];
    let totalRating = 0;
    let ratingVariance = 0;

    for (let i = 0; i < teamEntries.length; i++) {
        for (let j = i + 1; j < teamEntries.length; j++) {
            const [role, championKey] = teamEntries[i];
            const [role2, championKey2] = teamEntries[j];
            const duoResult = analyzeDuo(
                dataset,
                role,
                championKey,
                role2,
                championKey2,
                priorGames,
            );

            duoResults.push(duoResult);
            totalRating += duoResult.rating;
            ratingVariance += duoResult.ratingStdError ** 2;
        }
    }

    return {
        duoResults,
        totalRating,
        ratingVariance,
    };
}

export type AnalyzeMatchupResult = {
    roleA: Role;
    championKeyA: string;
    roleB: Role;
    championKeyB: string;
    rating: number;
    wins: number;
    games: number;
    ratingStdError: number;
};

export type AnalyzeMatchupsResult = {
    matchupResults: AnalyzeMatchupResult[];
    totalRating: number;
    ratingVariance: number;
};

/**
 * The lane opponent is faced all game; a top against a support barely meet. The
 * two carry effects of different size and reliability, so they are shrunk by
 * different amounts.
 */
export const matchupPriorGames = (
    priors: Pick<PriorGames, "laneMatchup" | "crossMatchup">,
    allyRole: Role,
    enemyRole: Role,
) => (allyRole === enemyRole ? priors.laneMatchup : priors.crossMatchup);

export function analyzeMatchup(
    dataset: Dataset,
    allyRole: Role,
    allyChampionKey: string,
    enemyRole: Role,
    enemyChampionKey: string,
    priorGames: number,
): AnalyzeMatchupResult {
    const roleStats = getStats(dataset, allyChampionKey, allyRole);
    const enemyRoleStats = getStats(dataset, enemyChampionKey, enemyRole);

    const expectedRating =
        winrateToRating(
            roleStats.games === 0 ? 0.5 : roleStats.wins / roleStats.games,
        ) -
        winrateToRating(
            enemyRoleStats.games === 0
                ? 0.5
                : enemyRoleStats.wins / enemyRoleStats.games,
        );
    const expectedWinrate = ratingToWinrate(expectedRating);

    const matchupStats = getStats(
        dataset,
        allyChampionKey,
        allyRole,
        "matchup",
        enemyRole,
        enemyChampionKey,
    );
    const enemyMatchupStats = getStats(
        dataset,
        enemyChampionKey,
        enemyRole,
        "matchup",
        allyRole,
        allyChampionKey,
    );
    const enemyLosses = enemyMatchupStats.games - enemyMatchupStats.wins;

    const wins = (matchupStats.wins + enemyLosses) / 2;
    const games = (matchupStats.games + enemyMatchupStats.games) / 2;

    const adjustedStats = addStats(
        {
            wins,
            games,
        },
        {
            wins: priorGames * expectedWinrate,
            games: priorGames,
        },
    );
    const winrate = adjustedStats.wins / adjustedStats.games;

    const actualRating = winrateToRating(winrate);
    const rating = actualRating - expectedRating;

    return {
        roleA: allyRole,
        championKeyA: allyChampionKey,
        roleB: enemyRole,
        championKeyB: enemyChampionKey,
        rating,
        wins:
            ratingToWinrate(winrateToRating(wins / games) - expectedRating) *
            games,
        games,
        ratingStdError: ratingStandardError(games, priorGames, winrate),
    };
}

export function analyzeMatchups(
    dataset: Dataset,
    team: Map<Role, string>,
    enemy: Map<Role, string>,
    priorGames: Pick<PriorGames, "laneMatchup" | "crossMatchup">,
): AnalyzeMatchupsResult {
    const matchupResults: AnalyzeMatchupResult[] = [];
    let totalRating = 0;
    let ratingVariance = 0;

    for (const [allyRole, allyChampionKey] of team) {
        for (const [enemyRole, enemyChampionKey] of enemy) {
            const matchupResult = analyzeMatchup(
                dataset,
                allyRole,
                allyChampionKey,
                enemyRole,
                enemyChampionKey,
                matchupPriorGames(priorGames, allyRole, enemyRole),
            );

            matchupResults.push(matchupResult);
            totalRating += matchupResult.rating;
            ratingVariance += matchupResult.ratingStdError ** 2;
        }
    }

    return {
        matchupResults,
        totalRating,
        ratingVariance,
    };
}
