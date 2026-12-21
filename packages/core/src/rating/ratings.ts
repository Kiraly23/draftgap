/** Empty cells carry no signal. Use half a win and a loss at the
 * boundaries only, so a first win or loss cannot yield an infinite logit. */
export function observedWinrate({ wins, games }: { wins: number; games: number }) {
    if (!Number.isFinite(games) || !Number.isFinite(wins) || games <= 0)
        return 0.5;
    if (wins <= 0) return 0.5 / (games + 1);
    if (wins >= games) return 1 - 0.5 / (games + 1);
    return wins / games;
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
