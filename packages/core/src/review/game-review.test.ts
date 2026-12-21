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

describe("deaths", () => {
    const at = (
        e: LcuTimelineEvent,
        x: number,
        y: number,
    ): LcuTimelineEvent => ({ ...e, position: { x, y } });

    it("says who killed you, and calls it a gank when their jungler came early", () => {
        // Their jungler (7) and ADC (9) kill you in your lane at 5:00
        const r = review([kill(300, 9, 4, [7])]);
        const d = r.deaths.find((d) => d.who === "me")!;
        expect(d.enemies.sort()).toEqual([7, 9]);
        expect(d.gank).toBe(true);
        expect(d.place).toEqual({ area: "bot" });
        expect(d.inOwnLane).toBe(true);
        expect(d.traded).toBe(false);
    });

    it("is no gank without their jungler, nor after the lanes", () => {
        const r = review([kill(300, 9, 4), kill(1000, 9, 4, [7])], {
            minutes: 20,
        });
        const [early, late] = r.deaths.filter((d) => d.who === "me");
        expect(early.gank).toBe(false);
        expect(late.gank).toBe(false);
    });

    it("places a death where the kill happened when the game says so", () => {
        const r = review([
            // The river, between the two jungles
            at(kill(300, 9, 4), 7400, 7400 + 0),
            // Deep in the red side's jungle
            at(kill(400, 9, 4), 10500, 7800),
            // Their base
            at(kill(500, 9, 4), 13800, 13800),
            // Your own jungle
            at(kill(600, 9, 4), 4000, 6500),
        ]);
        const places = r.deaths.map((d) => d.place);
        expect(places[0]).toEqual({ area: "mid" });
        expect(places[1]).toEqual({ area: "jungle", side: "theirs" });
        expect(places[2]).toEqual({ area: "base", side: "theirs" });
        expect(places[3]).toEqual({ area: "jungle", side: "ours" });
    });

    it("tells the river from the jungle", () => {
        const r = review([at(kill(300, 9, 4), 9800, 4600)]);
        expect(r.deaths[0].place).toEqual({ area: "river" });
    });

    it("says where your duo was: far, with you, or dead", () => {
        const r = review([
            // Your duo walks the blue jungle, far from your lane
            kill(300, 9, 4),
            // Your duo is in the fight
            kill(500, 9, 4, [8]),
            kill(503, 8, 2),
            // Your duo died just before you
            kill(700, 7, 2),
            kill(710, 9, 4),
        ]);
        const mine = r.deaths.filter((d) => d.who === "me");
        // The fixture's junglers stand at 5000, 5000: on the mid diagonal
        expect(mine[0].duo).toEqual({ state: "far", place: { area: "mid" } });
        expect(mine[1].duo).toEqual({ state: "with" });
        expect(mine[2].duo).toEqual({ state: "dead" });
    });

    it("compares your level and gold with your lane opponent's", () => {
        const r = review([kill(330, 9, 4)], {
            stats: (id: number, minute: number) =>
                id === 9
                    ? {
                          xp: minute * 500 + 700,
                          totalGold: 500 + minute * 400 + 900,
                      }
                    : {},
        });
        const d = r.deaths[0];
        expect(d.opponentId).toBe(9);
        // At 5:00 you have 2500 xp (level 6), they have 3200 (level 7)
        expect(d.levelDiff).toBe(-1);
        expect(d.goldDiff).toBe(-900);
    });

    it("names what your team lost in the minute after", () => {
        const r = review([kill(300, 9, 4), dragon(340, 7)]);
        expect(r.deaths[0].cost).toEqual({ thing: "DRAGON", after: 40 });
    });

    it("explains your duo's deaths too", () => {
        const r = review([kill(200, 7, 2)]);
        const d = r.deaths.find((d) => d.who === "partner")!;
        expect(d.victimId).toBe(2);
        expect(d.enemies).toEqual([7]);
        // A jungler dying to the other jungler is no gank
        expect(d.gank).toBe(false);
    });
});

describe("deaths together", () => {
    it("finds you and your duo dying within seconds of each other", () => {
        const r = review([kill(300, 9, 4), kill(306, 7, 2), dragon(340, 7)]);
        expect(r.duoDeaths).toEqual([
            { at: 300, traded: false, cost: { thing: "DRAGON", after: 40 } },
        ]);
        const flag = r.flags.find((f) => f.kind === "duo-death")!;
        expect(flag.at).toBe(300);
        expect(flag.severity).toBe(3);
    });

    it("does not pair deaths far apart", () => {
        const r = review([kill(300, 9, 4), kill(330, 7, 2)]);
        expect(r.duoDeaths).toEqual([]);
        expect(r.flags.some((f) => f.kind === "duo-death")).toBe(false);
    });

    it("counts a pair once, even with more deaths around", () => {
        const r = review([kill(300, 9, 4), kill(304, 7, 2), kill(308, 9, 3)]);
        expect(r.duoDeaths).toHaveLength(1);
    });
});
