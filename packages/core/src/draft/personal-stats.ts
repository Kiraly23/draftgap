import { Role } from "../models/Role";
import type { PersonalEdge } from "./personal-model";

/** What is known of you, reduced to what the draft score uses. */
export type PersonalStats = {
    /** Your results beyond what was expected, by `${championKey}:${role}`. */
    edges: Record<string, PersonalEdge>;
    /**
     * How much you played a champion in a role, in mastery points, by the
     * same key. It never adds strength of its own: it only says how much of
     * the champion's you can expect to get, and settles close picks.
     */
    practice: Record<string, number>;
};

/** Points from which you get all of a champion's strength: about 10 games. */
export const PRACTISED_POINTS = 10_000;

export const personalStatsKey = (championKey: string, role: Role) =>
    `${championKey}:${role}`;

/**
 * What your own results add to a champion's rating, nothing without a game on
 * it. The error is the luck of your games that reaches the rating, as for the
 * other terms, not all that is unknown about you (see `PersonalEdge`).
 */
export function personalRatingAdjustment(
    stats: PersonalStats | undefined,
    championKey: string,
    role: Role,
) {
    const edge = stats?.edges[personalStatsKey(championKey, role)];
    return { rating: edge?.rating ?? 0, ratingStdError: edge?.noise ?? 0 };
}

/**
 * The share of a rare pick's advantage you keep: what carries over to anyone,
 * and the rest as you get to know the champion.
 */
export function personalShare(
    stats: PersonalStats | undefined,
    championKey: string,
    role: Role,
    share: number,
) {
    const points = stats?.practice[personalStatsKey(championKey, role)] ?? 0;
    return share + (1 - share) * Math.min(1, points / PRACTISED_POINTS);
}
