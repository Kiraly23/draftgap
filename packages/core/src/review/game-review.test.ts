import { describe, expect, it } from "bun:test";
import { kill, puuidOf, rift } from "../focus/lcu-fixtures.test-util";
import { LcuTimelineEvent } from "../focus/lcu-games";
import { buildGameReview, positionsAt } from "./game-review";

/*
 * The rift fixture: ids 1-5 blue (100), 6-10 red (200), in top, jungle,
 * middle, ADC, support order. You are 4, blue's ADC; your duo is 2.
 */
const ME = puuidOf(4);
const DUO = puuidOf(2);

const dragon = (seconds: number, killerId: number): LcuTimelineEvent => ({
    type: "ELITE_MONSTER_KILL",
    timestamp: seconds * 1000,
    killerId,
    monsterType: "DRAGON",
});

function review(events: LcuTimelineEvent[] = [], options = {}) {
    const { game, timeline } = rift({ events, ...options });
    return buildGameReview(game, timeline, ME, DUO)!;
}

describe("buildGameReview", () => {
    it("knows who you and your duo are, and on which side", () => {
        const r = review();
        expect(r.me.id).toBe(4);
        expect(r.partner?.id).toBe(2);
        expect(r.myTeam).toBe(100);
        expect(r.players).toHaveLength(10);
    });

    it("leaves the duo out when they were not in the game", () => {
        const { game, timeline } = rift();
        const r = buildGameReview(game, timeline, ME, "nobody")!;
        expect(r.partner).toBeUndefined();
    });

    it("is undefined for a game you were not in", () => {
        const { game, timeline } = rift();
        expect(buildGameReview(game, timeline, "nobody")).toBeUndefined();
    });

    it("marks your kills, deaths and assists, and your duo's", () => {
        const r = review([
            kill(300, 4, 9),
            kill(400, 9, 4),
            kill(500, 2, 7, [4]),
        ]);
        const kinds = r.events.map((e) => [e.at, e.mine, e.partner]);
        expect(kinds).toEqual([
            [300, "kill", undefined],
            [400, "death", undefined],
            [500, "assist", "kill"],
        ]);
        expect(r.events.map((e) => e.ours)).toEqual([true, false, true]);
    });

    it("marks objectives by the side that took them", () => {
        const r = review([dragon(600, 7)]);
        expect(r.events[0]).toMatchObject({
            kind: "objective",
            monster: "DRAGON",
            ours: false,
        });
    });

    it("groups kills close in time into a fight", () => {
        const r = review([
            kill(600, 6, 1),
            kill(606, 7, 3, [8]),
            kill(612, 9, 4),
            kill(615, 2, 8),
            kill(900, 4, 9),
        ]);
        expect(r.fights).toEqual([
            { start: 600, end: 615, ours: 1, theirs: 3, withMe: true },
        ]);
    });

    it("puts a death with nothing in return and an objective lost after it first", () => {
        const r = review([kill(500, 9, 4), dragon(540, 7)]);
        expect(r.flags[0]).toMatchObject({ at: 500, severity: 3 });
        expect(r.flags.map((f) => f.kind)).toContain("lost-objective");
    });

    it("does not flag a death your team traded", () => {
        const r = review([kill(500, 9, 4), kill(508, 5, 9)]);
        expect(
            r.flags.find((f) => f.kind === "untraded-death"),
        ).toBeUndefined();
    });

    it("flags a minute where the team falls far behind in gold", () => {
        const r = review([], {
            stats: (id: number, minute: number) =>
                id <= 5 && minute >= 10
                    ? { totalGold: 500 + minute * 400 - 600 }
                    : {},
        });
        const swing = r.flags.find((f) => f.kind === "gold-swing");
        expect(swing?.at).toBe(540);
    });

    it("keeps the team's gold lead minute by minute", () => {
        const r = review([], {
            minutes: 3,
            stats: (id: number, minute: number) =>
                id === 4
                    ? { totalGold: 500 + minute * 400 + minute * 100 }
                    : {},
        });
        expect(r.goldDiff).toEqual([0, 100, 200, 300]);
    });
});

describe("positionsAt", () => {
    it("moves each player between the minutes the timeline knows", () => {
        const r = review([], { minutes: 2 });
        const at = positionsAt(r, 30);
        expect(at).toHaveLength(10);
        expect(at.find((p) => p.id === 4)).toMatchObject({ x: 13000, y: 1500 });
    });

    it("has nothing without positions", () => {
        const r = review([], { noPositions: true });
        expect(positionsAt(r, 30)).toEqual([]);
    });
});
