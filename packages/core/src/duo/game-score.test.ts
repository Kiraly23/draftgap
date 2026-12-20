import { describe, expect, it } from "bun:test";
import { Role } from "../models/Role";
import { LobbyPlayer, scoreLobby } from "./game-score";

const ROLES = [Role.Top, Role.Jungle, Role.Middle, Role.Bottom, Role.Support];

/** Ten average players: ids 1-5 blue (team 100), 6-10 red, in role order. */
function lobby(overrides: Record<number, Partial<LobbyPlayer>> = {}) {
    return Array.from({ length: 10 }, (_, i): LobbyPlayer => {
        const id = i + 1;
        const role = ROLES[i % 5];
        return {
            id,
            teamId: id <= 5 ? 100 : 200,
            role,
            killParticipation: 0.5,
            kda: 3,
            damageShare: 0.2,
            csPerMinute: role === Role.Support ? 1 : 7,
            visionPerMinute: 1,
            laneLead: 0,
            epicMonsters: 0,
            earlyKills: 0,
            ...overrides[id],
        };
    });
}

describe("scoreLobby", () => {
    it("puts the player best at everything first, and names the MVP", () => {
        const scores = scoreLobby(
            lobby({
                4: {
                    killParticipation: 0.8,
                    kda: 9,
                    damageShare: 0.4,
                    csPerMinute: 9,
                    visionPerMinute: 2,
                    laneLead: 3000,
                },
            }),
            100,
        );
        const best = scores.get(4)!;
        expect(best.rank).toBe(1);
        expect(best.badge).toBe("mvp");
        expect(best.score).toBe(100);
        expect(scores.get(9)!.score).toBeLessThan(best.score);
    });

    it("gives the losing team's best the ACE", () => {
        const scores = scoreLobby(lobby({ 9: { kda: 10 } }), 100);
        expect(scores.get(9)!.badge).toBe("ace");
        expect(
            [...scores.values()].filter((s) => s.badge === "mvp"),
        ).toHaveLength(1);
    });

    it("adds a few points for the win, all else equal", () => {
        const scores = scoreLobby(lobby(), 100);
        expect(scores.get(3)!.score - scores.get(8)!.score).toBe(5);
    });

    it("does not count a support's farm", () => {
        const low = scoreLobby(lobby({ 5: { csPerMinute: 0 } }), 100);
        const high = scoreLobby(lobby({ 5: { csPerMinute: 10 } }), 100);
        expect(low.get(5)!.score).toBe(high.get(5)!.score);
        expect(low.get(5)!.parts.some((p) => p.id === "farm")).toBe(false);
    });

    it("weighs a jungler's objectives against the enemy jungler's", () => {
        const scores = scoreLobby(
            lobby({ 2: { epicMonsters: 4 }, 7: { epicMonsters: 1 } }),
            100,
        );
        const objectives = scores.get(2)!.parts.find((p) => p.id === "epic")!;
        expect(objectives.value).toBeCloseTo(0.8, 9);
        expect(scores.get(2)!.score).toBeGreaterThan(scores.get(7)!.score);
    });

    it("bounds the lane lead and centres it on even", () => {
        const scores = scoreLobby(
            lobby({ 1: { laneLead: 9000 }, 6: { laneLead: -9000 } }),
            100,
        );
        expect(scores.get(1)!.parts.find((p) => p.id === "lane")!.value).toBe(
            1,
        );
        expect(scores.get(6)!.parts.find((p) => p.id === "lane")!.value).toBe(
            0,
        );
        const even = scoreLobby(lobby(), 100);
        expect(even.get(1)!.parts.find((p) => p.id === "lane")!.value).toBe(
            0.5,
        );
    });

    it("scores the lane as even without a timeline, weights summing to one", () => {
        const scores = scoreLobby(
            lobby(
                Object.fromEntries(
                    Array.from({ length: 10 }, (_, i) => [
                        i + 1,
                        { laneLead: undefined },
                    ]),
                ),
            ),
            100,
        );
        for (const s of scores.values()) {
            const total = s.parts.reduce((sum, p) => sum + p.weight, 0);
            expect(total).toBeCloseTo(1, 9);
            expect(s.score).toBeGreaterThanOrEqual(0);
            expect(s.score).toBeLessThanOrEqual(100);
        }
    });
    it("tells each part's own figure and place", () => {
        const players = lobby(
            Object.fromEntries(
                Array.from({ length: 10 }, (_, i) => [
                    i + 1,
                    { killParticipation: i / 10, laneLead: 500 },
                ]),
            ),
        );
        const parts = scoreLobby(players, 100).get(10)!.parts;
        const kp = parts.find((p) => p.id === "participation")!;
        expect(kp.stat).toBe(0.9);
        expect(kp.place).toBe(1);
        expect(parts.find((p) => p.id === "lane")!.stat).toBe(500);
    });
});
