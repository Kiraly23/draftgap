/** Rank corrections and averaging both sides can produce fractional counts.
 * Clamp raw rates to the same bounds as a winless or undefeated record.
 * If the counts already include a prior, only guard against logit singularities.
 */
export function observedWinrate(
    { wins, games }: { wins: number; games: number },
    priorGames = 0,
) {
    if (!Number.isFinite(games) || !Number.isFinite(wins) || games <= 0)
        return 0.5;
    const limit = priorGames > 0
        ? Number.EPSILON
        : Math.max(Number.EPSILON, 0.5 / (games + 1));
    return Math.max(limit, Math.min(1 - limit, wins / games));
}

export function ratingToWinrate(d: number) {
    return 1 / (1 + Math.pow(10, -d / 400));
}

// Get rating difference from winrate
export function winrateToRating(w: number) {
    return -400 * Math.log10(1 / w - 1);
}

// Get winrate for w1 against w2
export function getMatchupWinrate(w1: number, w2: number) {
    return ratingToWinrate(winrateToRating(w1) - winrateToRating(w2));
}

export function getDuoWinrate(w1: number, w2: number) {
    return ratingToWinrate(winrateToRating(w1) + winrateToRating(w2));
}
