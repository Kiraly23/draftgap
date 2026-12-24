import { describe, expect, it } from "bun:test";
import { winrateToRating } from "../rating/ratings";
import { adviseMe, personalEffect } from "./advice";
import type { PersonalStats } from "./personal-stats";
import type { Suggestion } from "./suggestions";

/** Picks far apart in rating, or `close` ones the data cannot tell apart. */
const row = (championKey: string, winrate: number, error = 1): Suggestion =>
    ({
        championKey,
        role: 3,
        draftResult: {
            totalRating: winrateToRating(winrate),
            winrate,
            ratingStdError: error,
            comparison: { variance: error ** 2, sources: new Map() },
        },
    }) as unknown as Suggestion;
const theory = [row("A", 0.56), row("B", 0.52), row("C", 0.49)];
const mine = [row("B", 0.57), row("A", 0.55), row("C", 0.49)];
const stats: PersonalStats = {
    edges: {
        "B:3": {
            rating: winrateToRating(0.54), ratingStdError: 15, noise: 9, reliability: 0.4,
            games: 200, wins: 116, effectiveGames: 180, expected: 0.52,
        },
    },
    practice: { "B:3": 200_000 },
};
const advise = (options: Partial<Parameters<typeof adviseMe>[0]>, bans: string[] = []) =>
    adviseMe({
        mode: "personal", rows: mine, theory, stats, known: true,
        rules: {
            bans: new Set(bans), owned: undefined, playerRole: 3,
            favourite: () => false, objective: "solid",
        },
        ...options,
    });
const picked = (result: ReturnType<typeof adviseMe>) => [
    result.pick?.suggestion.championKey,
    result.optimal?.suggestion.championKey,
    result.outside,
    result.fallback,
];

describe("the three modes", () => {
    it("follows the draft alone, or what is known of you", () => {
        expect(picked(advise({ mode: "optimal" }))).toEqual(["A", "A", false, undefined]);
        expect(picked(advise({}))).toEqual(["B", "A", false, undefined]);
    });

    it("says when nothing is known of you", () => {
        expect(picked(advise({ known: false }))).toEqual(["A", "A", false, "unknown"]);
    });

    it("keeps to the pool until it is exhausted", () => {
        const pool = { champions: ["C"], priority: [] };
        const mode = "pool" as const;
        expect(picked(advise({ mode, pool }))).toEqual(["C", "A", false, undefined]);
        expect(picked(advise({ mode, pool, known: false }))).toEqual(["C", "A", false, undefined]);
        expect(picked(advise({ mode, pool }, ["C"]))).toEqual(["B", "A", true, undefined]);
        expect(picked(advise({ mode }))).toEqual(["B", "A", false, "no-pool"]);
        expect(picked(advise({ mode, pool: { champions: [], priority: [] } }))[3]).toBe("no-pool");
    });

    it("splits the difference into results and strength kept", () => {
        const effect = personalEffect(mine[0], theory[1], stats);
        expect(effect.results).toBeCloseTo(4, 6);
        expect(effect.kept).toBeGreaterThan(0.5);
        expect(effect.practice).toBe(200_000);
        const none = personalEffect(theory[2], theory[2], stats);
        expect([none.results, none.kept, none.edge]).toEqual([0, 0, undefined]);
    });
});
