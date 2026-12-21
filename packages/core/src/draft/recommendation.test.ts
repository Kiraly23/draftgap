import { describe, expect, it } from "bun:test";
import { Role, ROLES } from "../models/Role";
import { defaultChampionRoleData } from "../models/dataset/ChampionRoleData";
import { type Dataset, removeRankBias } from "../models/dataset/Dataset";
import type { ChampionData } from "../models/dataset/ChampionData";
import { analyzeDraft, analyzeDuo, type AnalyzeDraftConfig } from "./analysis";
import { getSuggestions, neutralConfig, type Suggestion } from "./suggestions";
import { anticipateEnemyResponse } from "./anticipation";
import { pairedGap, recommend, type PickRules } from "./recommendation";
import { personalRatingAdjustment } from "./personal-stats";

const config: AnalyzeDraftConfig = {
    riskLevel: "medium", minGames: 1000, ignoreChampionWinrates: false, pickrateHalf: 0.02,
};
const stats = {
    overall: { games: 100, wins: 50 },
    byChampionRole: { "B:0": { games: 20, wins: 12 } },
    priorGames: 30,
};
const rules: PickRules = {
    playerRole: Role.Top, bans: new Set(), objective: "learn",
    favourite: () => false, mastery: (key) => key === "A" ? 100000 : 0,
};

function fixture() {
    const data = { championData: {} } as Dataset;
    const add = (key: string, role: Role, games: number, wins: number) => {
        const statsByRole = {} as ChampionData["statsByRole"];
        for (const r of ROLES) statsByRole[r] = defaultChampionRoleData();
        Object.assign(statsByRole[role], { games, wins });
        data.championData[key] = { key, id: key, name: key, i18n: {}, statsByRole };
    };
    add("A", Role.Top, 20000, 10400);
    add("B", Role.Top, 20000, 10000);
    add("C", Role.Jungle, 1000, 500);
    for (let i = 0; i < 100; i++) add("Z" + i, Role.Top, 3600, 1796);
    return { data, add };
}

const top = (data: Dataset, cfg = config, team = new Map<Role, string>()) =>
    getSuggestions(data, data, team, new Map(), cfg).filter((s) => s.role === Role.Top);
const pick = (rows: Suggestion[], opts: Partial<PickRules> = {}) =>
    recommend(rows, { ...rules, ...opts }).pick?.suggestion.championKey;

describe("draft advice", () => {
    it("keeps unavailable champions out even when visible or starred", () => {
        const rows = top(fixture().data);
        expect(pick(rows, { bans: new Set(["A"]), favourite: () => true })).toBe("B");
        expect(pick(rows, { owned: new Set(["B"]) })).toBe("B");
        expect(pick(rows, { owned: new Set() })).toBe("A");
        expect(pick(rows, { owned: new Set(["A"]), bans: new Set(["A"]) })).toBeUndefined();
        rows[0]!.draftResult.winrate = NaN;
        expect(pick(rows)).toBe("B");
    });

    it("cancels the uncertainty from a shared neutral ally", () => {
        const { data } = fixture();
        const before = top(data);
        const after = top(data, config, new Map([[Role.Jungle, "C"]]));
        expect(pick(before)).toBe("A");
        expect(pick(after)).toBe("A");
        expect(pairedGap(before[0]!, before[1]!)!.error).toBeCloseTo(
            pairedGap(after[0]!, after[1]!)!.error, 10,
        );
        expect(after[0]!.draftResult.ratingStdError).toBeGreaterThan(
            before[0]!.draftResult.ratingStdError,
        );
    });

    it("uses the chosen objective on genuinely close local picks only", () => {
        const { data } = fixture();
        data.championData.A.statsByRole[0].wins = 10001;
        const rows = top(data);
        expect(pick(rows)).toBe("B");
        expect(pick(rows, { objective: "familiar" })).toBe("A");
        expect(pick(rows, { favourite: (key) => key === "A" })).toBe("A");
        expect(pick(rows, { playerRole: undefined, favourite: (key) => key === "B" })).toBe("A");
    });

    it("pairs the same flex assignments and ignores scenarios unavailable to one pick", () => {
        const [a, b] = top(fixture().data);
        a.effects = [
            { scenario: 0, weight: 0.25, rating: 100, variance: 1 },
            { scenario: 1, weight: 0.5, rating: 5, variance: 1 },
            { scenario: 2, weight: 0.25, rating: 8, variance: 1 },
        ];
        b.effects = [
            { scenario: 2, weight: 0.25, rating: 4, variance: 3 },
            { scenario: 1, weight: 0.5, rating: 4, variance: 3 },
        ];
        const delta = pairedGap(a, b)!;
        expect(delta.gap).toBeCloseTo(2, 8);
        expect(delta.error).toBeCloseTo(Math.sqrt(6), 8);
    });

    it("keeps personal adjustments off other players and through a neutral response", () => {
        const { data, add } = fixture();
        add("D", Role.Middle, 10000, 5000);
        const personal = { ...config, personalStats: stats, playerRole: Role.Top };
        const scoreB = (cfg: AnalyzeDraftConfig) =>
            top(data, cfg).find((s) => s.championKey === "B")!.draftResult.winrate;
        expect(scoreB(personal)).toBeCloseTo(0.54, 9);
        expect(scoreB(neutralConfig(personal))).toBeCloseTo(0.5, 9);
        expect(scoreB({ ...personal, playerRole: Role.Jungle })).toBeCloseTo(0.5, 9);
        const result = anticipateEnemyResponse(
            data, data, top(data, personal), new Map(), new Map(), personal, { bans: ["A"] },
        );
        expect(result.find((s) => s.championKey === "B")!.anticipatedWinrate)
            .toBeCloseTo(0.54, 9);
    });

    it("keeps boundary records finite and leaves the empty pair at zero", () => {
        for (const wins of [0, 1]) {
            const total = { games: 1, wins };
            const rec = { ...stats, overall: total, byChampionRole: { "B:0": total } };
            expect(personalRatingAdjustment(rec, "B", 0).rating).toBe(0);
            const { data, add } = fixture();
            add("X", Role.Support, 1, wins);
            removeRankBias(data);
            const team = new Map<Role, string>([[0, "A"], [4, "X"]]);
            const analysis = analyzeDraft(data, data, team, new Map(), config);
            expect(Number.isFinite(analysis.winrate)).toBe(true);
            expect(analyzeDuo(data, 0, "A", 4, "X", 3700).wins).toBe(0);
            expect(data.championData.X.statsByRole[1].wins).toBe(0);
        }
    });
});
