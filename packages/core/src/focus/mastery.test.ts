import { describe, expect, it } from "bun:test";
import { Role } from "../models/Role";
import { Dataset } from "../models/dataset/Dataset";
import { defaultChampionRoleData } from "../models/dataset/ChampionRoleData";
import {
    computeFocusMastery,
    FocusGame,
    LaneBenchmark,
    laneOpponentShares,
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

        expect(computeFocusMastery([game(1)], shares, undefined).volume.share)
            .toBeCloseTo(1 / 65, 5);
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
        expect(mastery.level!.share).toBeCloseTo(2 / 3, 5);
        // (50 + 100 - 300) / 3
        expect(mastery.level!.averageXpMargin).toBeCloseTo(-50, 5);
    });

    it("leaves the lane level out until a game can be compared", () => {
        const withoutLaneData = computeFocusMastery(
            [game(1, "darius")],
            shares,
            benchmark,
        );
        const withoutBenchmark = computeFocusMastery(
            [game(1, "darius", { gold: 0, xp: 0, cs: 0 })],
            shares,
            undefined,
        );

        expect(withoutLaneData.level).toBeUndefined();
        expect(withoutBenchmark.level).toBeUndefined();
        // Volume and coverage alone
        expect(withoutLaneData.rate).toBeCloseTo((1 / 65 + 0.5) / 2, 5);
    });

    it("averages all three components once the lane level exists", () => {
        const mastery = computeFocusMastery(
            [game(1, "darius", { gold: 0, xp: 0, cs: 0 })],
            shares,
            benchmark,
        );

        expect(mastery.rate).toBeCloseTo((1 / 65 + 0.5 + 1) / 3, 5);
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
