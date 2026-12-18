import { describe, expect, it } from "bun:test";
import { Dataset } from "../models/dataset/Dataset";
import { Role } from "../models/Role";
import {
    FocusGame,
    LaneBenchmark,
    MIN_BENCHMARK_GAMES,
    PRIOR_GAMES,
    chanceAboveZero,
    computeFocusMastery,
    laneMetricFor,
    laneOpponentShares,
} from "./mastery";

const game = (gameId: number, over: Partial<FocusGame> = {}): FocusGame => ({
    gameId,
    championKey: "22",
    role: Role.Bottom,
    playedAt: gameId,
    win: true,
    ...over,
});

const lead = (cs: number, xp = 0, gold = 0) => ({ cs, xp, gold });

const datasetWith = (cells: Record<string, number>, role: Role = Role.Bottom) =>
    ({
        championData: {
            "22": {
                statsByRole: {
                    [role]: {
                        matchup: {
                            [role]: Object.fromEntries(
                                Object.entries(cells).map(([k, games]) => [
                                    k,
                                    { games },
                                ]),
                            ),
                        },
                    },
                },
            },
        },
    }) as unknown as Dataset;

describe("laneMetricFor", () => {
    it("judges the ADC on creeps and every other role on XP", () => {
        expect(laneMetricFor(Role.Bottom)).toBe("cs");
        expect(laneMetricFor(Role.Top)).toBe("xp");
        expect(laneMetricFor(Role.Jungle)).toBe("xp");
        expect(laneMetricFor(Role.Middle)).toBe("xp");
        expect(laneMetricFor(Role.Support)).toBe("xp");
    });
});

describe("chanceAboveZero", () => {
    it("is certain, impossible or a coin flip without spread", () => {
        expect(chanceAboveZero(5, 0)).toBe(1);
        expect(chanceAboveZero(-5, 0)).toBe(0);
        expect(chanceAboveZero(0, 0)).toBe(0.5);
        expect(chanceAboveZero(5, -3)).toBe(1);
        expect(chanceAboveZero(-5, -3)).toBe(0);
    });

    it("is a half at a margin of zero whatever the spread", () => {
        for (const spread of [0.001, 1, 19, 700, 1e9]) {
            expect(chanceAboveZero(0, spread)).toBeCloseTo(0.5, 6);
        }
    });

    it("matches the normal table", () => {
        expect(chanceAboveZero(1, 1)).toBeCloseTo(0.841345, 5);
        expect(chanceAboveZero(1.96, 1)).toBeCloseTo(0.975002, 5);
        expect(chanceAboveZero(-1.96, 1)).toBeCloseTo(0.024998, 5);
        expect(chanceAboveZero(2, 4)).toBeCloseTo(0.691462, 5);
    });

    it("is symmetric: the chances of a margin and its opposite sum to one", () => {
        for (const [mean, spread] of [
            [3, 7],
            [40, 19],
            [-120, 285],
        ]) {
            expect(
                chanceAboveZero(mean, spread) + chanceAboveZero(-mean, spread),
            ).toBeCloseTo(1, 6);
        }
    });

    it("grows with the margin and stays within 0 and 1 far in the tails", () => {
        let previous = 0;
        for (const mean of [-1e6, -50, -5, 0, 5, 50, 1e6]) {
            const p = chanceAboveZero(mean, 10);
            expect(p).toBeGreaterThanOrEqual(previous);
            expect(p).toBeGreaterThanOrEqual(0);
            expect(p).toBeLessThanOrEqual(1);
            expect(Number.isNaN(p)).toBe(false);
            previous = p;
        }
        expect(chanceAboveZero(1e6, 10)).toBe(1);
        expect(chanceAboveZero(-1e6, 10)).toBeLessThan(1e-12);
    });
});

describe("laneOpponentShares", () => {
    const focus = { championKey: "22", role: Role.Bottom };

    it("is empty for a champion or a role the dataset does not have", () => {
        expect(
            laneOpponentShares(datasetWith({}), { championKey: "99", role: Role.Bottom }),
        ).toEqual({});
        expect(laneOpponentShares(datasetWith({ "1": 10 }), { ...focus, role: Role.Top })).toEqual({});
        expect(
            laneOpponentShares(
                { championData: {} } as unknown as Dataset,
                focus,
            ),
        ).toEqual({});
    });

    it("is empty, not NaN, when no game was played", () => {
        expect(laneOpponentShares(datasetWith({}), focus)).toEqual({});
        expect(laneOpponentShares(datasetWith({ "1": 0, "2": 0 }), focus)).toEqual(
            {},
        );
    });

    it("shares games between opponents", () => {
        const shares = laneOpponentShares(datasetWith({ "1": 75, "2": 25 }), focus);
        expect(shares).toEqual({ "1": 0.75, "2": 0.25 });
    });

    it("drops an opponent met less than once every 200 games, keeping the 0.5 percent one", () => {
        const shares = laneOpponentShares(
            datasetWith({ "1": 199, "2": 1 }),
            focus,
        );
        expect(shares["2"]).toBe(0.005);
        const thin = laneOpponentShares(datasetWith({ "1": 200, "2": 1 }), focus);
        expect(Object.keys(thin)).toEqual(["1"]);
        // What is left is not renormalized
        expect(thin["1"]).toBeCloseTo(200 / 201, 10);
    });

    it("reads the other bottom role when asked", () => {
        const dataset = {
            championData: {
                "22": {
                    statsByRole: {
                        [Role.Bottom]: {
                            matchup: {
                                [Role.Bottom]: { "1": { games: 10 } },
                                [Role.Support]: { "7": { games: 5 }, "8": { games: 5 } },
                            },
                        },
                    },
                },
            },
        } as unknown as Dataset;
        expect(laneOpponentShares(dataset, focus, Role.Support)).toEqual({
            "7": 0.5,
            "8": 0.5,
        });
    });
});

describe("computeFocusMastery: volume", () => {
    it("is zero for no game at all, without NaN", () => {
        const m = computeFocusMastery([], {}, undefined);
        expect(m.volume).toEqual({ games: 0, target: 65, share: 0 });
        expect(m.rate).toBe(0);
        expect(m.level).toBeUndefined();
        expect(m.deaths).toBeUndefined();
        expect(m.coverage).toMatchObject({ share: 0, faced: 0, total: 0, missing: [] });
    });

    it("caps the share at one past the target", () => {
        const games = Array.from({ length: 10 }, (_, i) => game(i));
        const m = computeFocusMastery(games, {}, undefined, { targetGames: 4 });
        expect(m.volume.share).toBe(1);
        expect(m.volume.games).toBe(10);
        expect(computeFocusMastery(games.slice(0, 4), {}, undefined, { targetGames: 4 }).volume.share).toBe(1);
    });

    it("has no volume with a target of zero or less, instead of dividing by it", () => {
        const games = [game(1)];
        for (const targetGames of [0, -5]) {
            const m = computeFocusMastery(games, {}, undefined, { targetGames });
            expect(m.volume.share).toBe(0);
            expect(Number.isNaN(m.rate)).toBe(false);
        }
    });
});

describe("computeFocusMastery: coverage", () => {
    it("weighs opponents by how often they come up", () => {
        const m = computeFocusMastery(
            [game(1, { opponentKey: "1" }), game(2, { opponentKey: "1" })],
            { "1": 0.6, "2": 0.3, "3": 0.1 },
            undefined,
        );
        expect(m.coverage.share).toBeCloseTo(0.6, 10);
        expect(m.coverage.faced).toBe(1);
        expect(m.coverage.total).toBe(3);
        expect(m.coverage.missing).toEqual([
            { championKey: "2", share: 0.3 },
            { championKey: "3", share: 0.1 },
        ]);
    });

    it("normalizes shares that do not sum to one, as laneOpponentShares leaves them", () => {
        const m = computeFocusMastery(
            [game(1, { opponentKey: "1" })],
            { "1": 0.25, "2": 0.25 },
            undefined,
        );
        expect(m.coverage.share).toBeCloseTo(0.5, 10);
    });

    it("ignores opponents outside the shares and games without an opponent", () => {
        const m = computeFocusMastery(
            [game(1, { opponentKey: "99" }), game(2), game(3, { opponentKey: undefined })],
            { "1": 1 },
            undefined,
        );
        expect(m.coverage.share).toBe(0);
        expect(m.coverage.faced).toBe(0);
    });

    it("is zero, not NaN, when every share is zero", () => {
        const m = computeFocusMastery(
            [game(1, { opponentKey: "1" })],
            { "1": 0 },
            undefined,
        );
        expect(m.coverage.share).toBe(0);
        expect(m.coverage.faced).toBe(1);
    });

    it("averages the lane mates in the bottom lane and keeps them apart", () => {
        const m = computeFocusMastery(
            [game(1, { opponentKey: "1", laneMateKey: "7" })],
            { "1": 1 },
            undefined,
            { laneMateShares: { "7": 0.5, "8": 0.5 } },
        );
        expect(m.coverage.share).toBeCloseTo((1 + 0.5) / 2, 10);
        expect(m.coverage.laneMates?.share).toBeCloseTo(0.5, 10);
        expect(m.coverage.laneMates?.missing).toEqual([
            { championKey: "8", share: 0.5 },
        ]);
        // Without lane mate shares, nothing is averaged in
        const alone = computeFocusMastery(
            [game(1, { opponentKey: "1" })],
            { "1": 1 },
            undefined,
        );
        expect(alone.coverage.laneMates).toBeUndefined();
        expect(alone.coverage.share).toBe(1);
    });

    it("counts empty lane mate shares as an uncovered half", () => {
        const m = computeFocusMastery(
            [game(1, { opponentKey: "1" })],
            { "1": 1 },
            undefined,
            { laneMateShares: {} },
        );
        expect(m.coverage.share).toBe(0.5);
    });
});

describe("computeFocusMastery: level", () => {
    it("is absent until a game has the lane at 15", () => {
        const m = computeFocusMastery([game(1), game(2)], {}, undefined, {
            metric: "cs",
        });
        expect(m.level).toBeUndefined();
        // The rate then only averages volume and coverage
        expect(m.rate).toBeCloseTo((2 / 65 + 0) / 2, 10);
    });

    it("shrinks a single game toward zero by the prior's weight", () => {
        const m = computeFocusMastery(
            [game(1, { at15: lead(30) })],
            {},
            undefined,
            { metric: "cs" },
        );
        expect(m.level).toMatchObject({
            metric: "cs",
            reference: "opponent",
            games: 1,
            rawMargin: 30,
            prior: { margin: 0, games: 0 },
        });
        expect(m.level!.margin).toBeCloseTo(30 / (1 + PRIOR_GAMES), 10);
        // The spread is the default for a few games: 19 creeps
        expect(m.level!.spread).toBeCloseTo(19 / Math.sqrt(1 + PRIOR_GAMES), 10);
        expect(m.level!.share).toBeGreaterThan(0.5);
        expect(m.level!.share).toBeLessThan(0.8);
    });

    it("does not call a champion mastered on a margin of two creeps in one game", () => {
        const m = computeFocusMastery(
            [game(1, { at15: lead(2) })],
            {},
            undefined,
            { metric: "cs" },
        );
        expect(m.level!.share).toBeLessThan(0.6);
    });

    it("judges XP for the solo lanes by default", () => {
        const m = computeFocusMastery(
            [game(1, { at15: lead(-100, 700) })],
            {},
            undefined,
        );
        expect(m.level?.metric).toBe("xp");
        expect(m.level?.rawMargin).toBe(700);
        expect(m.level!.spread).toBeCloseTo(700 / Math.sqrt(6), 10);
    });

    it("measures a margin against the matchup benchmark from 200 games, not 199", () => {
        const benchmark: LaneBenchmark = {
            overall: lead(5),
            byOpponent: {
                "1": { ...lead(10), games: MIN_BENCHMARK_GAMES },
                "2": { ...lead(10), games: MIN_BENCHMARK_GAMES - 1 },
            },
            games: 5000,
        };
        const margin = (opponentKey?: string) =>
            computeFocusMastery(
                [game(1, { opponentKey, at15: lead(20) })],
                {},
                benchmark,
                { metric: "cs" },
            ).level!;
        expect(margin("1").rawMargin).toBe(10);
        expect(margin("2").rawMargin).toBe(15);
        expect(margin("unknown").rawMargin).toBe(15);
        expect(margin(undefined).rawMargin).toBe(15);
        expect(margin("1").reference).toBe("benchmark");
    });

    it("starts from the other champions of the role and ignores other roles and its own games", () => {
        const own = [game(1, { at15: lead(0) })];
        const roleGames = [
            // The same game, logged on the focus: not an "other"
            game(1, { at15: lead(1000) }),
            game(2, { championKey: "99", at15: lead(10) }),
            game(3, { championKey: "99", at15: lead(10) }),
            // Another role: not comparable
            game(4, { championKey: "99", role: Role.Top, at15: lead(500) }),
        ];
        const m = computeFocusMastery(own, {}, undefined, {
            metric: "cs",
            roleGames,
        });
        // The others' mean (20 / (2 + 5)) is the prior of a zero margin
        const prior = 20 / (2 + PRIOR_GAMES);
        expect(m.level!.prior.games).toBe(2);
        expect(m.level!.prior.margin).toBeCloseTo(prior, 10);
        expect(m.level!.margin).toBeCloseTo((0 + PRIOR_GAMES * prior) / (1 + PRIOR_GAMES), 10);
    });

    it("does nothing with role games when there is no game of the focus", () => {
        const m = computeFocusMastery([], {}, undefined, {
            roleGames: [game(2, { championKey: "99", at15: lead(10) })],
        });
        expect(m.level).toBeUndefined();
        expect(m.deaths).toBeUndefined();
    });

    it("measures the spread of the games once there are eight of them", () => {
        const games = Array.from({ length: 8 }, (_, i) =>
            game(i + 1, { at15: lead(i % 2 === 0 ? 30 : -30) }),
        );
        const m = computeFocusMastery(games, {}, undefined, { metric: "cs" });
        // Eight margins of plus or minus 30: sample deviation sqrt(8 * 900 / 7)
        const sd = Math.sqrt((8 * 900) / 7);
        expect(m.level!.spread).toBeCloseTo(sd / Math.sqrt(8 + PRIOR_GAMES), 10);
        expect(m.level!.margin).toBeCloseTo(0, 10);
        expect(m.level!.share).toBeCloseTo(0.5, 6);
    });

    it("uses the default spread with seven games", () => {
        const games = Array.from({ length: 7 }, (_, i) =>
            game(i + 1, { at15: lead(i % 2 === 0 ? 30 : -30) }),
        );
        const m = computeFocusMastery(games, {}, undefined, { metric: "cs" });
        expect(m.level!.spread).toBeCloseTo(19 / Math.sqrt(7 + PRIOR_GAMES), 10);
    });

    it("stays a number when every margin is the same", () => {
        const games = Array.from({ length: 8 }, (_, i) =>
            game(i + 1, { at15: lead(12) }),
        );
        const m = computeFocusMastery(games, {}, undefined, { metric: "cs" });
        expect(m.level!.spread).toBe(0);
        expect(m.level!.share).toBe(1);
        expect(Number.isNaN(m.rate)).toBe(false);
        const behind = computeFocusMastery(
            games.map((g) => ({ ...g, at15: lead(-12) })),
            {},
            undefined,
            { metric: "cs" },
        );
        expect(behind.level!.share).toBe(0);
    });

    it("averages the three components into the rate", () => {
        const m = computeFocusMastery(
            [game(1, { opponentKey: "1", at15: lead(40) })],
            { "1": 1 },
            undefined,
            { metric: "cs", targetGames: 2 },
        );
        expect(m.rate).toBeCloseTo((0.5 + 1 + m.level!.share) / 3, 10);
        expect(m.rate).toBeGreaterThanOrEqual(0);
        expect(m.rate).toBeLessThanOrEqual(1);
    });
});

describe("computeFocusMastery: early deaths", () => {
    it("is the plain average without games on other champions", () => {
        const m = computeFocusMastery(
            [
                game(1, { early: { deaths: 2, takedowns: 1 } }),
                game(2, { early: { deaths: 0, takedowns: 0 } }),
                game(3),
            ],
            {},
            undefined,
        );
        expect(m.deaths).toEqual({ perGame: 1, rawPerGame: 1, games: 2 });
    });

    it("shrinks toward the other champions' deaths", () => {
        const m = computeFocusMastery(
            [game(1, { early: { deaths: 4, takedowns: 0 } })],
            {},
            undefined,
            {
                roleGames: [
                    game(2, { championKey: "9", early: { deaths: 1, takedowns: 0 } }),
                    game(3, { championKey: "9", early: { deaths: 3, takedowns: 0 } }),
                ],
            },
        );
        expect(m.deaths!.rawPerGame).toBe(4);
        expect(m.deaths!.prior).toEqual({ perGame: 2, games: 2 });
        expect(m.deaths!.perGame).toBeCloseTo((4 + PRIOR_GAMES * 2) / (1 + PRIOR_GAMES), 10);
    });

    it("is absent when no game has a timeline, even if others do", () => {
        const m = computeFocusMastery([game(1)], {}, undefined, {
            roleGames: [
                game(2, { championKey: "9", early: { deaths: 1, takedowns: 0 } }),
            ],
        });
        expect(m.deaths).toBeUndefined();
    });

    it("does not enter the rate", () => {
        const withDeaths = computeFocusMastery(
            [game(1, { early: { deaths: 9, takedowns: 0 } })],
            {},
            undefined,
        );
        const without = computeFocusMastery([game(1)], {}, undefined);
        expect(withDeaths.rate).toBe(without.rate);
    });
});
