import { describe, expect, it } from "bun:test";
import { Role } from "../models/Role";
import { Dataset } from "../models/dataset/Dataset";
import { defaultChampionRoleData } from "../models/dataset/ChampionRoleData";
import {
    chanceAboveZero,
    computeFocusMastery,
    FocusGame,
    LaneBenchmark,
    laneOpponentShares,
    PRIOR_GAMES,
} from "./mastery";

const game = (
    gameId: number,
    opponentKey?: string,
    at15?: FocusGame["at15"],
): FocusGame => ({
    gameId,
    championKey: "266",
    role: Role.Top,
    playedAt: gameId,
    win: gameId % 2 === 0,
    opponentKey,
    at15,
});

const shares = { darius: 0.5, garen: 0.3, irelia: 0.2 };

const benchmark: LaneBenchmark = {
    overall: { gold: 300, xp: 400, cs: 6 },
    byOpponent: {
        // Enough games to judge against
        darius: { gold: -200, xp: -100, cs: -2, games: 5000 },
        // Too thin: the overall figure applies
        garen: { gold: 900, xp: 1500, cs: 20, games: 50 },
    },
    games: 60000,
};

describe("computeFocusMastery", () => {
    it("counts volume against the target, and stops at full", () => {
        const games = Array.from({ length: 80 }, (_, i) => game(i));

        expect(
            computeFocusMastery([game(1)], shares, undefined).volume.share,
        ).toBeCloseTo(1 / 65, 5);
        expect(computeFocusMastery(games, shares, undefined).volume.share).toBe(
            1,
        );
    });

    it("weighs coverage by how often each opponent comes up", () => {
        const mastery = computeFocusMastery(
            [game(1, "darius"), game(2, "darius"), game(3, "irelia")],
            shares,
            undefined,
        );

        expect(mastery.coverage.share).toBeCloseTo(0.7, 5);
        expect(mastery.coverage.faced).toBe(2);
        expect(mastery.coverage.total).toBe(3);
        expect(mastery.coverage.missing).toEqual([
            { championKey: "garen", share: 0.3 },
        ]);
    });

    it("lists the missing opponents, the most common first", () => {
        const mastery = computeFocusMastery([], shares, undefined);

        expect(mastery.coverage.missing.map((m) => m.championKey)).toEqual([
            "darius",
            "garen",
            "irelia",
        ]);
    });

    it("judges each game against its own matchup when the data allows", () => {
        const mastery = computeFocusMastery(
            [
                // Behind in lane, but ahead of the average Darius game
                game(1, "darius", { gold: -100, xp: -50, cs: 0 }),
                // Thin benchmark for Garen: judged on the overall +400
                game(2, "garen", { gold: 400, xp: 500, cs: 8 }),
                // No opponent known: judged on the overall
                game(3, undefined, { gold: 0, xp: 100, cs: 0 }),
            ],
            shares,
            benchmark,
        );

        expect(mastery.level!.games).toBe(3);
        expect(mastery.level!.reference).toBe("benchmark");
        // (50 + 100 - 300) / 3
        expect(mastery.level!.rawMargin).toBeCloseTo(-50, 5);
        // No other champion: pulled toward the reference itself
        expect(mastery.level!.margin).toBeCloseTo(-150 / (3 + PRIOR_GAMES), 5);
        expect(mastery.level!.prior).toEqual({ margin: 0, games: 0 });
    });

    it("leaves the lane level out until a game has the lane at 15", () => {
        const mastery = computeFocusMastery(
            [game(1, "darius")],
            shares,
            benchmark,
        );

        expect(mastery.level).toBeUndefined();
        // Volume and coverage alone
        expect(mastery.rate).toBeCloseTo((1 / 65 + 0.5) / 2, 5);
    });

    it("judges against the opponent in front when there is no benchmark", () => {
        const mastery = computeFocusMastery(
            [
                game(1, "darius", { gold: -300, xp: 120, cs: -4 }),
                game(2, "garen", { gold: 200, xp: -80, cs: 6 }),
            ],
            shares,
            undefined,
        );

        expect(mastery.level!.reference).toBe("opponent");
        expect(mastery.level!.rawMargin).toBeCloseTo(20, 5);
        expect(mastery.level!.margin).toBeCloseTo(40 / (2 + PRIOR_GAMES), 5);
    });

    it("judges an ADC on creeps rather than XP", () => {
        const mastery = computeFocusMastery(
            [
                game(1, "darius", { gold: 0, xp: 300, cs: -5 }),
                game(2, "garen", { gold: 0, xp: -300, cs: 12 }),
            ],
            shares,
            undefined,
            { metric: "cs" },
        );

        expect(mastery.level!.metric).toBe("cs");
        expect(mastery.level!.rawMargin).toBeCloseTo(3.5, 5);
    });

    it("keeps a champion played once away from 0% and 100%", () => {
        // Two creeps behind once used to read as a lane never held
        const behind = computeFocusMastery(
            [game(1, "darius", { gold: 0, xp: 0, cs: -2 })],
            shares,
            undefined,
            { metric: "cs" },
        );
        const ahead = computeFocusMastery(
            [game(1, "darius", { gold: 0, xp: 0, cs: 2 })],
            shares,
            undefined,
            { metric: "cs" },
        );

        expect(behind.level!.share).toBeGreaterThan(0.4);
        expect(behind.level!.share).toBeLessThan(0.5);
        expect(ahead.level!.share).toBeCloseTo(1 - behind.level!.share, 5);
    });

    it("starts a champion from the role's other champions", () => {
        const others = Array.from({ length: 10 }, (_, i) => ({
            ...game(100 + i, "garen", { gold: 0, xp: 0, cs: 10 }),
            championKey: "other",
        }));
        const own = [game(1, "darius", { gold: 0, xp: 0, cs: -2 })];

        const mastery = computeFocusMastery(own, shares, undefined, {
            metric: "cs",
            // The champion's own games are in the role too: not counted twice
            roleGames: [...others, ...own],
        });

        const prior = 100 / (10 + PRIOR_GAMES);
        expect(mastery.level!.prior.games).toBe(10);
        expect(mastery.level!.prior.margin).toBeCloseTo(prior, 5);
        expect(mastery.level!.margin).toBeCloseTo(
            (-2 + PRIOR_GAMES * prior) / (1 + PRIOR_GAMES),
            5,
        );
        expect(mastery.level!.share).toBeGreaterThan(0.5);
    });

    it("does not measure other champions against this one's benchmark", () => {
        const others = Array.from({ length: 10 }, (_, i) => ({
            ...game(100 + i, "garen", { gold: 0, xp: 0, cs: 0 }),
            championKey: "other",
        }));
        const own = [
            game(1, "irelia", { gold: 0, xp: 0, cs: 16 }),
            game(2, "irelia", { gold: 0, xp: 0, cs: 16 }),
        ];

        const mastery = computeFocusMastery(own, shares, benchmark, {
            metric: "cs",
            roleGames: [...others, ...own],
        });

        // Ahead of the overall +6 by 10 in both games, and nothing else to go
        // by than the benchmark's average player
        expect(mastery.level!.prior).toEqual({ margin: 0, games: 0 });
        expect(mastery.level!.margin).toBeCloseTo(20 / (2 + PRIOR_GAMES), 5);
        expect(mastery.level!.share).toBeGreaterThan(0.5);
    });

    it("leaves the same champion out of the other champions", () => {
        // Played before the focus started: same champion, same role
        const before = Array.from({ length: 4 }, (_, i) =>
            game(100 + i, "garen", { gold: 0, xp: 0, cs: 10 }),
        );
        const own = [game(1, "darius", { gold: 0, xp: 0, cs: 0 })];

        const mastery = computeFocusMastery(own, shares, undefined, {
            metric: "cs",
            roleGames: [...before, ...own],
        });

        expect(mastery.level!.prior.games).toBe(0);
    });

    it("lets the champion's own games take over as they come", () => {
        const others = Array.from({ length: 10 }, (_, i) => ({
            ...game(100 + i, "garen", { gold: 0, xp: 0, cs: 10 }),
            championKey: "other",
        }));
        const own = Array.from({ length: 40 }, (_, i) =>
            game(i, "darius", { gold: 0, xp: 0, cs: i % 2 ? -1 : -9 }),
        );

        const mastery = computeFocusMastery(own, shares, undefined, {
            metric: "cs",
            roleGames: others,
        });

        expect(mastery.level!.rawMargin).toBeCloseTo(-5, 5);
        expect(mastery.level!.margin).toBeLessThan(-3);
        expect(mastery.level!.share).toBeLessThan(0.3);
        // Measured on the 50 games rather than assumed
        expect(mastery.level!.spread).toBeLessThan(10 / Math.sqrt(45));
    });

    it("estimates deaths before 15 minutes the same way, outside the rate", () => {
        const others = Array.from({ length: 10 }, (_, i) => ({
            ...game(100 + i, "garen"),
            championKey: "other",
            early: { deaths: 1, takedowns: 2 },
        }));
        const own = [
            { ...game(1, "darius"), early: { deaths: 4, takedowns: 0 } },
        ];

        const mastery = computeFocusMastery(own, shares, undefined, {
            roleGames: others,
        });

        expect(mastery.deaths!.rawPerGame).toBe(4);
        expect(mastery.deaths!.perGame).toBeCloseTo(
            (4 + PRIOR_GAMES * 1) / (1 + PRIOR_GAMES),
            5,
        );
        expect(mastery.deaths!.prior).toEqual({ perGame: 1, games: 10 });
        expect(mastery.rate).toBeCloseTo((1 / 65 + 0.5) / 2, 5);
    });

    it("counts the enemy supports as much as the enemy ADCs in the bottom lane", () => {
        const supports = { thresh: 0.6, nami: 0.4 };
        const mastery = computeFocusMastery(
            [
                { ...game(1, "darius"), laneMateKey: "thresh" },
                { ...game(2, "darius"), laneMateKey: "nami" },
            ],
            shares,
            undefined,
            { laneMateShares: supports },
        );

        // Half of the ADCs met, all of the supports
        expect(mastery.coverage.laneMates!.share).toBeCloseTo(1, 5);
        expect(mastery.coverage.share).toBeCloseTo((0.5 + 1) / 2, 5);
        expect(mastery.coverage.missing.map((m) => m.championKey)).toEqual([
            "garen",
            "irelia",
        ]);
    });

    it("averages all three components once the lane level exists", () => {
        const mastery = computeFocusMastery(
            [game(1, "darius", { gold: 0, xp: 0, cs: 0 })],
            shares,
            benchmark,
        );

        // 100 XP over the average Darius game, once, with no other champion
        const share = chanceAboveZero(
            100 / (1 + PRIOR_GAMES),
            700 / Math.sqrt(1 + PRIOR_GAMES),
        );
        expect(mastery.level!.share).toBeCloseTo(share, 5);
        expect(mastery.rate).toBeCloseTo((1 / 65 + 0.5 + share) / 3, 5);
    });
});

describe("chanceAboveZero", () => {
    it("follows the normal distribution", () => {
        expect(chanceAboveZero(0, 1)).toBeCloseTo(0.5, 6);
        expect(chanceAboveZero(1, 1)).toBeCloseTo(0.841345, 5);
        expect(chanceAboveZero(-1.96, 1)).toBeCloseTo(0.025, 4);
        expect(chanceAboveZero(3, 0)).toBe(1);
    });
});

describe("laneOpponentShares", () => {
    it("drops opponents met less than once every 200 games", () => {
        const roleData = defaultChampionRoleData();
        roleData.matchup[Role.Top] = {
            a: { championKey: "a", games: 6000, wins: 3000 },
            b: { championKey: "b", games: 3980, wins: 2000 },
            rare: { championKey: "rare", games: 20, wins: 10 },
        };
        const dataset = {
            championData: {
                "266": { statsByRole: { [Role.Top]: roleData } },
            },
        } as unknown as Dataset;

        const result = laneOpponentShares(dataset, {
            championKey: "266",
            role: Role.Top,
        });

        expect(Object.keys(result).sort()).toEqual(["a", "b"]);
        expect(result.a).toBeCloseTo(0.6, 5);
    });
});
