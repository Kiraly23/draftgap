import { describe, expect, it } from "bun:test";
import { LcuGame } from "../focus/lcu-games";
import {
    calibrationOf,
    DraftRecord,
    draftMatchesGame,
    GIVE_UP_ATTEMPTS,
    GIVE_UP_MS,
    isCalibrationQueue,
    isDraftRecord,
    resultOf,
    shouldGiveUp,
} from "./calibration";

const record = (winrate: number, win?: boolean): DraftRecord => ({
    gameId: Math.random(),
    recordedAt: 0,
    winrate,
    winrateStdError: 0.02,
    ally: [],
    enemy: [],
    win,
});

describe("calibrationOf", () => {
    it("scores the predictions against a flat 50 %", () => {
        const c = calibrationOf([
            record(0.6, true),
            record(0.4, false),
            record(0.55, false),
            // Not played yet, and a remake: neither counts
            record(0.7),
            { ...record(0.7, true), void: "remake" },
        ]);
        expect(c.games).toBe(3);
        expect(c.wins).toBe(1);
        expect(c.predicted).toBeCloseTo(0.5167, 3);
        expect(c.brier).toBeCloseTo((0.16 + 0.16 + 0.3025) / 3, 6);
        expect(c.flatBrier).toBeCloseTo(0.25, 6);
        expect(c.brierGain).toBeCloseTo(c.flatBrier - c.brier, 9);
    });

    it("gives the gain's standard error from the games' spread", () => {
        // Gains: 0.25-0.16 = 0.09, 0.09, 0.25-0.3025 = -0.0525
        const c = calibrationOf([
            record(0.6, true),
            record(0.4, false),
            record(0.55, false),
        ]);
        const gains = [0.09, 0.09, -0.0525];
        const m = gains.reduce((s, g) => s + g, 0) / 3;
        const sd = Math.sqrt(gains.reduce((s, g) => s + (g - m) ** 2, 0) / 2);
        expect(c.brierGainStdError).toBeCloseTo(sd / Math.sqrt(3), 9);
        // 0.0425 against a margin of 2 x 0.0475: not distinguishable
        expect(c.verdict).toBe("undecided");
    });

    it("calls a verdict only past two standard errors", () => {
        const good = Array.from({ length: 200 }, (_, i) =>
            i % 2 ? record(0.7, true) : record(0.3, false),
        );
        expect(calibrationOf(good).verdict).toBe("better");
        const bad = Array.from({ length: 200 }, (_, i) =>
            i % 2 ? record(0.3, true) : record(0.7, false),
        );
        expect(calibrationOf(bad).verdict).toBe("worse");
        // Predictions spread a few points, results a coin: undecided
        const noisy = Array.from({ length: 40 }, (_, i) =>
            record(0.5 + ((i % 5) - 2) * 0.01, i % 3 === 0),
        );
        expect(calibrationOf(noisy).verdict).toBe("undecided");
        expect(calibrationOf([]).verdict).toBe("undecided");
        expect(calibrationOf([record(0.6, true)]).verdict).toBe("undecided");
    });

    it("counts only the queues asked for", () => {
        const c = calibrationOf(
            [
                { ...record(0.6, true), queueId: 420 },
                { ...record(0.6, true), queueId: 400 },
                record(0.6, true),
            ],
            [420, 440],
        );
        expect(c.games).toBe(1);
    });

    it("bins the games by predicted winrate", () => {
        const c = calibrationOf([
            record(0.46, false),
            record(0.5, true),
            record(0.52, false),
            record(0.53, true),
        ]);
        expect(c.bins.map((b) => b.games)).toEqual([1, 0, 2, 1]);
        expect(c.bins[2].wins).toBe(1);
    });
});

describe("resultOf", () => {
    const game = (duration: number, win: boolean): LcuGame => ({
        gameId: 1,
        gameDuration: duration,
        participantIdentities: [
            { participantId: 3, player: { puuid: "me" } },
            { participantId: 7, player: { puuid: "them" } },
        ],
        participants: [
            { participantId: 3, championId: 1, stats: { win } },
            { participantId: 7, championId: 2, stats: { win: !win } },
        ],
    });

    it("reads the player's own result", () => {
        expect(resultOf(game(1800, true), "me")).toBe(true);
        expect(resultOf(game(1800, true), "them")).toBe(false);
        expect(resultOf(game(1800, true), "nobody")).toBe("unreadable");
    });

    it("does not count a remake", () => {
        expect(resultOf(game(200, true), "me")).toBe("remake");
    });

    it("does not call a game without a duration a remake", () => {
        const g = game(1800, true);
        delete g.gameDuration;
        expect(resultOf(g, "me")).toBe("unreadable");
    });
});

describe("isDraftRecord", () => {
    it("keeps well-formed records", () => {
        expect(isDraftRecord(record(0.5, true))).toBe(true);
        expect(
            isDraftRecord({
                ...record(0.5),
                queueId: 420,
                puuid: "me",
                attempts: 2,
                riskLevel: "medium",
                ignoreChampionWinrates: false,
            }),
        ).toBe(true);
    });

    it("drops anything else", () => {
        expect(isDraftRecord(null)).toBe(false);
        expect(isDraftRecord("x")).toBe(false);
        expect(isDraftRecord({ ...record(0.5), winrate: "0.5" })).toBe(false);
        expect(isDraftRecord({ ...record(0.5), winrate: 2 })).toBe(false);
        expect(isDraftRecord({ ...record(0.5), ally: [1] })).toBe(false);
        expect(isDraftRecord({ ...record(0.5), win: "yes" })).toBe(false);
        expect(isDraftRecord({ ...record(0.5), void: "other" })).toBe(false);
        expect(isDraftRecord({ ...record(0.5), riskLevel: "wild" })).toBe(
            false,
        );
    });
});

describe("isCalibrationQueue", () => {
    it("keeps draft queues only", () => {
        expect(isCalibrationQueue(400)).toBe(true);
        expect(isCalibrationQueue(420)).toBe(true);
        expect(isCalibrationQueue(440)).toBe(true);
        expect(isCalibrationQueue(450)).toBe(false);
        expect(isCalibrationQueue(undefined)).toBe(false);
    });
});

describe("draftMatchesGame", () => {
    const players = (keys: string[]) =>
        keys.map((championKey) => ({ championKey }));

    it("matches the same champions in any order", () => {
        expect(
            draftMatchesGame(
                { ally: ["1", "2", "3"], enemy: ["4", "5"] },
                {
                    allies: players(["3", "1", "2"]),
                    enemies: players(["5", "4"]),
                },
            ),
        ).toBe(true);
    });

    it("rejects a different champion or side", () => {
        expect(
            draftMatchesGame(
                { ally: ["1", "2"], enemy: ["4", "5"] },
                { allies: players(["1", "9"]), enemies: players(["4", "5"]) },
            ),
        ).toBe(false);
        expect(
            draftMatchesGame(
                { ally: ["4", "5"], enemy: ["1", "2"] },
                { allies: players(["1", "2"]), enemies: players(["4", "5"]) },
            ),
        ).toBe(false);
    });
});

describe("shouldGiveUp", () => {
    it("waits for both the attempts and the days", () => {
        const old = GIVE_UP_MS + 1;
        expect(shouldGiveUp(record(0.5), old)).toBe(false);
        expect(
            shouldGiveUp({ ...record(0.5), attempts: GIVE_UP_ATTEMPTS }, 1000),
        ).toBe(false);
        expect(
            shouldGiveUp({ ...record(0.5), attempts: GIVE_UP_ATTEMPTS }, old),
        ).toBe(true);
    });
});
