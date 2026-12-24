import type { AdviceMode } from "../models/user/Config";
import type { Role } from "../models/Role";
import { ratingToWinrate } from "../rating/ratings";
import { personalStatsKey, type PersonalStats } from "./personal-stats";
import { type PickRules, recommend, recommendFromPool } from "./recommendation";
import type { Suggestion } from "./suggestions";

/**
 * In Personnel, how many winrate points mastery alone may give up between
 * picks too close to call. Chosen among 0.5, 1, 1.5, 2, 3 and no cap by
 * `apps/backtest/src/mastery-cap-simulation.ts`: when a champion never played
 * costs 4 points, the value closest to what is published on real players, 1.5
 * loses the least and gives the fewest bad picks. 1 to 2 is about the same; no
 * cap is better only when that cost nears 8 points.
 */
export const MASTERY_CAP = 1.5;

/** Why a mode could not be followed. */
export type AdviceFallback = "unknown" | "no-pool";

/** What of you a mode lets into the scores: nothing in Optimal. */
export const personalInputs = (
    mode: AdviceMode,
    stats: PersonalStats | undefined,
    pool: { champions: string[] } | undefined,
) => ({
    personalStats: mode === "optimal" ? undefined : stats,
    // What you ask for by name is not left out for being rarely played
    alwaysSuggest: mode === "pool" ? pool?.champions : undefined,
});

/**
 * The pick advised to you in a mode, next to what the draft alone would
 * advise. A mode without what it needs falls back, and says so: nothing known
 * of you in the role leaves the draft alone, no pool leaves your own record.
 */
export function adviseMe(options: {
    mode: AdviceMode;
    /** Scored with what is known of you. */
    rows: Suggestion[];
    /** The same picks, scored from the draft alone. */
    theory: Suggestion[];
    pool?: { champions: string[]; priority: string[] };
    stats?: PersonalStats;
    /** Whether `stats` says anything about the role. */
    known: boolean;
    rules: Omit<PickRules, "mastery">;
}) {
    const { mode, rows, theory, pool, stats, known, rules } = options;
    const bare: PickRules = {
        ...rules,
        objective: "solid",
        favourite: () => false,
        mastery: () => 0,
    };
    const optimal = recommend(theory, bare);
    const inPool = mode === "pool" && !!pool?.champions.length;
    const fallback: AdviceFallback | undefined =
        mode === "pool" && !inPool
            ? "no-pool"
            : mode === "personal" && !known
              ? "unknown"
              : undefined;
    if (mode === "optimal" || (!known && !inPool))
        return { ...optimal, outside: false, optimal: optimal.pick, fallback };

    const mine: PickRules = {
        ...rules,
        favourite: (key, role) =>
            inPool
                ? pool.priority.includes(key)
                : rules.favourite(key, role) || !!pool?.priority.includes(key),
        mastery: (key) =>
            rules.playerRole === undefined
                ? 0
                : (stats?.practice[personalStatsKey(key, rules.playerRole)] ??
                  0),
        masteryCap: inPool ? undefined : MASTERY_CAP,
    };
    const advice = inPool
        ? recommendFromPool(rows, mine, new Set(pool.champions))
        : { ...recommend(rows, mine), outside: false };
    return { ...advice, optimal: optimal.pick, fallback };
}

/** What a rating is worth in winrate points, near 50 %. */
const points = (rating: number) => (ratingToWinrate(rating) - 0.5) * 100;

/**
 * What knowing you changes in a pick's score, in winrate points: your results
 * beyond what was expected, and the strength of a rare champion you keep
 * because you know it. Together they are the whole difference.
 */
export function personalEffect(
    mine: Suggestion,
    theory: Suggestion,
    stats: PersonalStats | undefined,
    championWeight = 1,
) {
    const key = personalStatsKey(mine.championKey, mine.role as Role);
    const edge = stats?.edges[key];
    const total = mine.draftResult.totalRating - theory.draftResult.totalRating;
    const results = (edge?.rating ?? 0) * championWeight;
    return {
        results: points(results),
        kept: points(total - results),
        practice: stats?.practice[key] ?? 0,
        edge,
    };
}
