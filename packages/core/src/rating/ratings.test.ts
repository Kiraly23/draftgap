import { describe, expect, it } from "bun:test";
import { observedWinrate, winrateToRating } from "./ratings";

describe("observed winrate", () => {
    it("stays monotone after fractional rank and side adjustments", () => {
        for (const games of [0.5, 1, 10, 1000]) {
            let previous = 0;
            for (const wins of [0, 0.1, 0.25, games / 2, games - 0.25, games - 0.1, games]) {
                const p = observedWinrate({ games, wins });
                expect(p).toBeGreaterThanOrEqual(previous);
                expect(Number.isFinite(winrateToRating(p))).toBe(true);
                expect(p + observedWinrate({ games, wins: games - wins })).toBeCloseTo(1, 12);
                previous = p;
            }
        }
    });

    it("preserves integer counts and does not smooth a posterior twice", () => {
        expect(observedWinrate({ games: 0, wins: 0 })).toBe(0.5);
        expect(observedWinrate({ games: 10, wins: 0 })).toBeCloseTo(0.5 / 11, 12);
        expect(observedWinrate({ games: 10, wins: 1 })).toBe(0.1);
        expect(observedWinrate({ games: 10, wins: 0.25 }, 1)).toBe(0.025);
        expect(observedWinrate({ games: 10, wins: 9.75 }, 1)).toBe(0.975);
    });
});
