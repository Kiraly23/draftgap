import { Dataset } from "../models/dataset/Dataset";
import { ROLES, Role } from "../models/Role";
import { observedWinrate, winrateToRating } from "../rating/ratings";
import { getStats } from "../draft/utils";
import { PriorGames } from "./risk-level";

const RATING_SCALE = 400 / Math.LN10;
/** Sampling variance of a single game's rating, at a 50% winrate. */
const PER_GAME_VARIANCE = RATING_SCALE ** 2 / 0.25;

export type EmpiricalPriorOptions = {
    /** Cells below this are too noisy for their own noise to be estimated. */
    minCellGames?: number;
    /** Only look at champion/roles that are actually played. */
    minRoleGames?: number;
    /** Guards against a broken dataset producing an absurd prior. */
    bounds?: { min: number; max: number };
    /**
     * Below this share of real signal the effect is treated as absent.
     *
     * The noise term is a delta-method approximation, which understates the
     * true variance of a log-odds by a little; on data with no effect at all
     * this leaves a residual of roughly 2% that would otherwise be mistaken for
     * signal. Anything under this floor is not distinguishable from that.
     */
    minSignalShare?: number;
};

export type EmpiricalPriorEstimate = {
    /** Games of prior this effect is worth. */
    priorGames: number;
    /** Standard deviation of the real effect, in rating points. */
    trueSpread: number;
    /** Share of the observed spread that is real rather than noise. */
    signalShare: number;
    cells: number;
};

type Observation = { delta: number; games: number; winrate: number };

/**
 * Estimate how strong a prior an effect deserves, from the data itself.
 *
 * For a normal-normal model the Bayes-optimal shrinkage weight on n observed
 * games is n / (n + sigma^2/tau^2), so the ideal prior is exactly the ratio of
 * per-game sampling variance to the true spread of the effect.
 *
 * tau^2 is not observable directly — the spread we see mixes real variation
 * with sampling noise — but the noise is computable from the sample sizes, so
 * subtracting it leaves the real variation.
 *
 * Returns undefined when no real signal can be separated from the noise, which
 * is a meaningful answer in itself: it means the effect should be ignored.
 */
function estimatePrior(
    observations: Observation[],
    bounds: { min: number; max: number },
    minSignalShare: number,
): EmpiricalPriorEstimate | undefined {
    if (observations.length < 100) return undefined;

    const mean =
        observations.reduce((sum, o) => sum + o.delta, 0) / observations.length;
    const observedVariance =
        observations.reduce((sum, o) => sum + (o.delta - mean) ** 2, 0) /
        (observations.length - 1);

    const meanNoise =
        observations.reduce(
            (sum, o) =>
                sum +
                RATING_SCALE ** 2 / (o.games * o.winrate * (1 - o.winrate)),
            0,
        ) / observations.length;

    const trueVariance = observedVariance - meanNoise;
    if (trueVariance / observedVariance < minSignalShare) return undefined;

    return {
        priorGames: Math.min(
            bounds.max,
            Math.max(bounds.min, PER_GAME_VARIANCE / trueVariance),
        ),
        trueSpread: Math.sqrt(trueVariance),
        signalShare: trueVariance / observedVariance,
        cells: observations.length,
    };
}

/**
 * Reference priors for the duo and matchup terms, measured on a dataset.
 *
 * Matchups are split by whether the two champions share a role, because the
 * lane opponent carries a markedly stronger and more reliable effect.
 *
 * The champion term is deliberately absent: `analyzeChampion` does not shrink
 * towards 50%, it blends the current patch with the champion's own 30-day
 * winrate. That is a recency tradeoff rather than a shrinkage, and this method
 * does not describe it.
 *
 * Must be given a dataset that still carries matchup and synergy data — the
 * current-patch dataset has it stripped out.
 */
export function estimatePriorGames(
    dataset: Dataset,
    {
        minCellGames = 200,
        minRoleGames = 1000,
        bounds = { min: 100, max: 20000 },
        minSignalShare = 0.05,
    }: EmpiricalPriorOptions = {},
): {
    priorGames: Partial<PriorGames>;
    laneMatchup?: EmpiricalPriorEstimate;
    crossMatchup?: EmpiricalPriorEstimate;
    duo?: EmpiricalPriorEstimate;
} {
    const laneMatchups: Observation[] = [];
    const crossMatchups: Observation[] = [];
    const duos: Observation[] = [];

    for (const [key, champion] of Object.entries(dataset.championData)) {
        for (const role of ROLES) {
            const roleData = champion.statsByRole[role];
            if (!roleData || roleData.games < minRoleGames) continue;

            const own = getStats(dataset, key, role);
            if (own.games === 0) continue;
            const ownRating = winrateToRating(observedWinrate(own));

            for (const otherRole of ROLES) {
                const collect = (
                    cells: Record<string, { games: number; wins: number }>,
                    into: Observation[],
                    // Duos add the two ratings, matchups subtract them
                    sign: 1 | -1,
                ) => {
                    for (const [otherKey, cell] of Object.entries(
                        cells ?? {},
                    )) {
                        if (cell.games < minCellGames) continue;

                        const winrate = cell.wins / cell.games;
                        if (winrate <= 0 || winrate >= 1) continue;

                        const other = getStats(
                            dataset,
                            otherKey,
                            otherRole as Role,
                        );
                        if (other.games === 0) continue;

                        const expected =
                            ownRating +
                            sign * winrateToRating(observedWinrate(other));

                        into.push({
                            delta: winrateToRating(winrate) - expected,
                            games: cell.games,
                            winrate,
                        });
                    }
                };

                // A lane opponent is faced all game; a top against a
                // support barely meet, and the effects differ in both size and
                // reliability, so they are estimated apart.
                collect(
                    roleData.matchup[otherRole],
                    role === otherRole ? laneMatchups : crossMatchups,
                    -1,
                );
                collect(roleData.synergy[otherRole], duos, 1);
            }
        }
    }

    const laneMatchup = estimatePrior(laneMatchups, bounds, minSignalShare);
    const crossMatchup = estimatePrior(crossMatchups, bounds, minSignalShare);
    const duo = estimatePrior(duos, bounds, minSignalShare);

    const priorGames: Partial<PriorGames> = {};
    if (laneMatchup)
        priorGames.laneMatchup = Math.round(laneMatchup.priorGames);
    if (crossMatchup)
        priorGames.crossMatchup = Math.round(crossMatchup.priorGames);
    if (duo) priorGames.duo = Math.round(duo.priorGames);

    return { priorGames, laneMatchup, crossMatchup, duo };
}
