import { describe, expect, it } from "bun:test";
import { evaluateChronologically, splitDays, verdictOf, type Sample } from "./temporal";
import { exportRecords, type DraftRecord } from "../draft/calibration";

const rows = (n: number): Sample[] => Array.from({ length: n }, (_, i) => ({
    at: Date.UTC(2026, 0, i + 1), id: String(i), won: i % 2 === 0,
    terms: { champion: i % 2 ? -17 : 17, duo: i % 3, matchup: i % 5 },
}));

describe("out-of-time model comparison", () => {
    it("sorts dates and never cuts a UTC match day in two", () => {
        const games = rows(5);
        games.push({ ...games[3]!, id: "another", at: games[3]!.at + 5000 });
        const split = splitDays(games.reverse());
        expect(split.train.map((r) => r.id)).toEqual(["0", "1", "2"]);
        expect(split.validation.map((r) => r.id)).toEqual(["3", "another"]);
        expect(split.test.map((r) => r.id)).toEqual(["4"]);
    });

    it("rejects duplicated matches and insufficient time coverage", () => {
        expect(() => splitDays(rows(2))).toThrow();
        expect(() => splitDays([...rows(3), ...rows(1)])).toThrow();
    });

    it("does not use future results to select a model or train coefficients", () => {
        const games = rows(60);
        const first = evaluateChronologically(games);
        for (const row of games.slice(48)) row.won = !row.won;
        const next = evaluateChronologically(games);
        expect(first.validation).toEqual(next.validation);
        expect(first.selectedOnValidation).toBe(next.selectedOnValidation);
        expect(first.heldOut[0]!.logLoss).not.toBe(next.heldOut[0]!.logLoss);
        expect(first.selectedMinusFixedLogLoss.interval95).toHaveLength(2);
        expect(first.heldOut.every((v) => Number.isFinite(v.brierScore))).toBe(true);
    });

    it("excludes other accounts, remakes and unresolved games from export", () => {
        const r: DraftRecord = {
            gameId: 1, winrate: 0.51, winrateStdError: 0.02, ally: [], enemy: [],
            recordedAt: 1, win: true, puuid: "private",
        };
        const out = exportRecords([
            r, { ...r, puuid: "other" }, { ...r, win: undefined }, { ...r, void: "remake" },
        ], "private");
        expect(out).toHaveLength(1);
        expect(JSON.stringify(out)).not.toContain("private");
    });
});

describe("verdict", () => {
    const days = (n: number, interval95: number[] | null) => ({ days: n, interval95 });
    it("needs ten test days before saying anything", () => {
        expect(verdictOf("ridge", "fixed", days(9, null))).toBe("too-few-days");
    });
    it("reads the sign of the whole interval", () => {
        expect(verdictOf("ridge", "fixed", days(12, [-0.02, -0.001]))).toBe("better");
        expect(verdictOf("ridge", "fixed", days(12, [0.001, 0.02]))).toBe("worse");
        expect(verdictOf("ridge", "fixed", days(12, [-0.01, 0.01]))).toBe("no-difference");
    });
    it("has nothing to compare when validation keeps the fixed weights", () => {
        expect(verdictOf("fixed", "fixed", days(12, [0, 0]))).toBe("same-model");
    });
    it("comes with the report, on the test period's size", () => {
        const report = evaluateChronologically(rows(60));
        expect(report.verdict.testGames).toBe(report.windows.test.count);
        expect(report.verdict.testDays).toBe(report.selectedMinusFixedLogLoss.days);
    });
});
