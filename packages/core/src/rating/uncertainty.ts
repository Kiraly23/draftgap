const RATING_SCALE = 400 / Math.LN10;

// Winrates are clamped away from 0 and 1: p(1-p) appears in a denominator, and
// a 100% winrate over 3 games must not produce an infinite standard error.
const MIN_WINRATE = 0.01;
const MAX_WINRATE = 0.99;

/**
 * Standard error of a rating estimated from `games` observed games shrunk
 * towards a prior of `priorGames`.
 *
 * The posterior winrate is p = (wins + priorGames * priorWinrate) / (games +
 * priorGames), so only the observed games carry sampling noise:
 *
 *   Var(p) = games * p(1-p) / (games + priorGames)^2
 *
 * Propagated through rating(p) = (400/ln10) * ln(p / (1-p)), whose derivative
 * is (400/ln10) / (p(1-p)), this gives the expression below.
 *
 * Note this is the noise of the estimator, not a measure of how informative it
 * is: with no observed games the rating is exactly the prior and does not move,
 * so the standard error is zero while the estimate carries no information.
 */
export function ratingStandardError(
    games: number,
    priorGames: number,
    winrate: number,
) {
    if (games <= 0) return 0;

    const p = Math.min(Math.max(winrate, MIN_WINRATE), MAX_WINRATE);
    return (
        (RATING_SCALE * Math.sqrt(games)) /
        ((games + priorGames) * Math.sqrt(p * (1 - p)))
    );
}

/**
 * Convert a standard error expressed in rating points into winrate points,
 * linearising around `winrate`.
 */
export function ratingErrorToWinrateError(
    ratingError: number,
    winrate: number,
) {
    const p = Math.min(Math.max(winrate, MIN_WINRATE), MAX_WINRATE);
    return (ratingError * p * (1 - p)) / RATING_SCALE;
}

/** Combine independent standard errors. */
export function combineStandardErrors(...errors: number[]) {
    return Math.sqrt(errors.reduce((sum, error) => sum + error * error, 0));
}
