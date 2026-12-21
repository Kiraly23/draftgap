import { ratingToWinrate } from "@draftgap/core/src/rating/ratings";

/** "+1.2", "−0.4": a sign on both sides, so a small loss never reads as a gain. */
export function signed(value: number, digits = 1) {
    const rounded = value.toFixed(digits);
    if (Number(rounded) === 0) return (0).toFixed(digits);
    return value > 0 ? `+${rounded}` : `−${Math.abs(value).toFixed(digits)}`;
}

/** A rating difference as winrate points around an even game. */
export function ratingPoints(rating: number) {
    return (ratingToWinrate(rating) - 0.5) * 100;
}

export function percent(share: number) {
    return `${Math.round(share * 100)}%`;
}

/** Text colour by direction, the same convention as the suggestion reasons. */
export function directionClass(value: number, deadZone = 0.05) {
    if (value > deadZone) return "text-winrate-good";
    if (value < -deadZone) return "text-winrate-shiggo";
    return "text-neutral-400";
}

export function formatGames(games: number) {
    return games >= 1000 ? `${(games / 1000).toFixed(1)}k` : `${Math.round(games)}`;
}
