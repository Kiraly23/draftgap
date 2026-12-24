import { describe, expect, it } from "bun:test";
import { Role } from "../models/Role";
import { ratingToWinrate, winrateToRating } from "../rating/ratings";
import { fitPersonalEdges, PersonalGame } from "./personal-model";

const DAY = 24 * 3600 * 1000;
const NOW = 1000 * DAY;

/** Games with the wins spread evenly, `every` days apart up to `until` ago. */
function played(
    championKey: string,
    games: number,
    wins: number,
    options: Partial<PersonalGame> & { ago?: number } = {},
): PersonalGame[] {
    const { ago = 0, ...rest } = options;
    return Array.from({ length: games }, (_, i) => ({
        championKey,
        role: Role.Bottom,
        queueId: 420,
        playedAt: NOW - ago * DAY,
        win: Math.floor(((i + 1) * wins) / games) > Math.floor((i * wins) / games),
        ...rest,
    }));
}
const strengths: Record<string, number> = { strong: 0.54, weak: 0.48 };
const fit = (games: PersonalGame[]) =>
    fitPersonalEdges(
        games,
        (key) => winrateToRating(strengths[key] ?? 0.5),
        NOW,
    );
/** An edge in winrate points, around 50 %. */
const points = (rating: number) => (ratingToWinrate(rating) - 0.5) * 100;

describe("personal edges", () => {
    it("gives nothing to an average player on a strong champion", () => {
        const edges = fit([
            ...played("strong", 100, 54),
            ...played("other", 200, 100),
            ...played("weak", 100, 48),
        ]);
        for (const edge of Object.values(edges))
            expect(Math.abs(points(edge.rating))).toBeLessThan(0.05);
        expect(edges["strong:3"].expected).toBeCloseTo(0.54, 2);
    });

    it("does not take a good player's level for an edge", () => {
        const edges = fit([
            ...played("a", 300, 165),
            ...played("b", 300, 165),
            ...played("c", 300, 165),
        ]);
        for (const edge of Object.values(edges))
            expect(points(edge.rating)).toBeLessThan(1);
    });

    it("believes 200 games far more than 10", () => {
        const others = played("other", 300, 150);
        const many = fit([...played("weak", 200, 116), ...others])["weak:3"];
        const few = fit([...played("a", 10, 7), ...others])["a:3"];
        expect(points(many.rating)).toBeGreaterThan(3);
        expect(points(few.rating)).toBeGreaterThan(0);
        expect(points(few.rating)).toBeLessThan(1);
        expect(many.reliability).toBeGreaterThan(few.reliability);
        expect(many.ratingStdError).toBeLessThan(few.ratingStdError);
    });

    it("counts old games less, without erasing them", () => {
        const others = played("other", 300, 150);
        const at = (ago: number) =>
            fit([...played("a", 100, 60, { ago }), ...others])["a:3"];
        expect(at(180).effectiveGames).toBeCloseTo(50, 6);
        expect(at(180).games).toBe(100);
        expect(at(0).rating).toBeGreaterThan(at(180).rating);
        expect(at(180).rating).toBeGreaterThan(at(720).rating);
        expect(at(720).rating).toBeGreaterThan(0);
    });

    it("is not thrown by one losing streak", () => {
        const before = [
            ...played("a", 150, 84, { ago: 60 }),
            ...played("other", 200, 100, { ago: 60 }),
        ];
        const calm = fit(before)["a:3"];
        const streak = fit([...before, ...played("a", 7, 0)])["a:3"];
        expect(streak.rating).toBeLessThan(calm.rating);
        expect(points(calm.rating) - points(streak.rating)).toBeLessThan(1.5);
    });

    it("keeps roles apart, and queues at their own level", () => {
        const edges = fit([
            ...played("a", 100, 62),
            ...played("a", 100, 40, { role: Role.Middle }),
            ...played("b", 100, 50),
            ...played("b", 100, 50, { role: Role.Middle }),
        ]);
        expect(edges["a:3"].rating).toBeGreaterThan(0);
        expect(edges["a:2"].rating).toBeLessThan(0);

        // Winning more in an easier queue is a level, not an edge
        const easier = fit([
            ...played("a", 150, 90, { queueId: 440 }),
            ...played("b", 150, 90, { queueId: 440 }),
            ...played("a", 150, 75),
            ...played("b", 150, 75),
        ]);
        expect(easier["a:3"].rating).toBeCloseTo(easier["b:3"].rating, 6);
    });

    it("stays finite on extreme records and future dates", () => {
        for (const wins of [0, 1, 40]) {
            const games = Math.max(1, wins);
            const edge = fit(played("a", games, wins, { ago: -5 }))["a:3"];
            expect(Number.isFinite(edge.rating)).toBe(true);
            expect(Math.abs(points(edge.rating))).toBeLessThan(6);
            expect(edge.effectiveGames).toBe(games);
            expect(edge.reliability).toBeWithin(0, 1);
        }
        expect(fit([])).toEqual({});
    });

    it("leaves out a champion whose strength is unknown", () => {
        const games = played("a", 50, 30);
        expect(fitPersonalEdges(games, () => undefined, NOW)).toEqual({});
        expect(fitPersonalEdges(games, () => NaN, NOW)).toEqual({});
    });
});
