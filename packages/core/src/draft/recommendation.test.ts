import { describe, expect, it } from "bun:test";
import { Role, ROLES } from "../models/Role";
import { defaultChampionRoleData } from "../models/dataset/ChampionRoleData";
import { type Dataset, removeRankBias } from "../models/dataset/Dataset";
import type { ChampionData } from "../models/dataset/ChampionData";
import { analyzeDraft, analyzeDuo, analyzeMatchup, type AnalyzeDraftConfig } from "./analysis";
import { getSuggestions, neutralConfig, type Suggestion } from "./suggestions";
import { anticipateEnemyResponse } from "./anticipation";
import { pairedGap, recommend, recommendFromPool, type PickRules } from "./recommendation";
import type { PersonalStats } from "./personal-stats";
import { winrateToRating } from "../rating/ratings";

const config: AnalyzeDraftConfig = {
    riskLevel: "medium", minGames: 1000, ignoreChampionWinrates: false, pickrateHalf: 0.02,
};
const stats: PersonalStats = {
    edges: {
        "B:0": {
            rating: winrateToRating(0.54), noise: 5, ratingStdError: 15,
            reliability: 0.3, games: 120, wins: 70, effectiveGames: 100,
            expected: 0.5,
        },
    },
    practice: {},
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
        expect(delta.error).toBeCloseTo(2, 8);
    });

    it("does not turn a clear mean advantage into a tie when roles are uncertain", () => {
        const [a, b] = top(fixture().data);
        const effects = (values: number[]) => values.map((rating, scenario) => ({
            scenario, weight: 1 / values.length, variance: 100, rating,
        }));
        a.draftResult.totalRating = 30;
        b.draftResult.totalRating = 0;
        for (const ratings of [[30], [60, 0]]) {
            a.effects = effects(ratings);
            b.effects = effects(ratings.map(() => 0));
            const delta = pairedGap(a, b)!;
            expect(delta.gap).toBe(30);
            expect(delta.error).toBeCloseTo(Math.sqrt(200), 8);
            const advice = recommend([a, b], { ...rules, favourite: (key) => key === "B" });
            expect(advice.pick?.suggestion.championKey).toBe("A");
            expect(advice.tied.size).toBe(1);
        }
    });

    it("keeps role risk in the prudent score for close contenders", () => {
        const [a, b] = top(fixture().data);
        a.draftResult.totalRating = 1;
        b.draftResult.totalRating = 0;
        a.effects = [
            { scenario: 0, weight: 0.75, rating: 5, variance: 1 },
            { scenario: 1, weight: 0.25, rating: -11, variance: 9 },
        ];
        b.effects = a.effects.map((e) => ({ ...e, rating: 0, variance: 0 }));
        expect(pairedGap(a, b)!.error).toBeCloseTo(1.5, 8);
        expect(pick([a, b], { objective: "solid" })).toBe("B");
        expect(pick([a, b], { objective: "familiar" })).toBe("A");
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

    it("keeps unobserved synergies and matchups neutral even with extreme priors", () => {
        const { data, add } = fixture();
        add("D", Role.Top, 100, 0);
        add("E", Role.Jungle, 100, 0);
        add("F", Role.Top, 100, 100);
        expect(analyzeDuo(data, Role.Top, "D", Role.Jungle, "E", 3700).rating)
            .toBeCloseTo(0, 8);
        expect(analyzeMatchup(data, Role.Top, "D", Role.Top, "F", 590).rating)
            .toBeCloseTo(0, 8);
    });

    it("keeps to the pool, and says so when it has to leave it", () => {
        const rows = top(fixture().data, { ...config, minGames: 0 });
        const from = (pool: string[], bans: string[] = []) => {
            const { pick, outside } = recommendFromPool(
                rows, { ...rules, bans: new Set(bans) }, new Set(pool),
            );
            return [pick?.suggestion.championKey, outside];
        };
        expect(from(["B"])).toEqual(["B", false]);
        expect(from(["B", "Z3"], ["B"])).toEqual(["Z3", false]);
        expect(from(["B", "Z3"], ["B", "Z3"])).toEqual(["A", true]);
        expect(from(["unknown"])).toEqual(["A", true]);
        expect(from(["B"], rows.map((s) => s.championKey))).toEqual([undefined, false]);
    });
});

describe("what mastery may give up", () => {
    const row = (championKey: string, winrate: number) => {
        const totalRating = winrateToRating(winrate);
        return {
            championKey,
            role: Role.Top,
            draftResult: { totalRating, winrate, ratingStdError: 10 },
            effects: [
                { scenario: 0, weight: 1, rating: totalRating, variance: 100 },
            ],
        } as unknown as Suggestion;
    };
    const familiar = (gap: number, masteryCap?: number, extra = 0) =>
        recommend([row("best", 0.53), row("known", 0.53 - gap / 100 + extra)], {
            ...rules,
            objective: "familiar",
            mastery: (key) => (key === "known" ? 200_000 : 0),
            masteryCap,
        }).pick!.suggestion.championKey;

    it("stops at the cap", () => {
        expect(familiar(2.5)).toBe("known");
        expect(familiar(2.5, 1.5)).toBe("best");
        expect(familiar(1.5, 1.5)).toBe("known");
        expect(familiar(0.5, 0)).toBe("best");
    });

    it("leaves an edge your games have shown in the score", () => {
        // 2.5 points behind from the draft alone, 2 of them made up by results
        expect(familiar(2.5, 1.5, 0.02)).toBe("known");
        expect(familiar(2.5, 0, 0.03)).toBe("known");
    });

    it("does not bear on favourites, nor on learning", () => {
        const rows = [row("best", 0.53), row("other", 0.505)];
        const at = (opts: Partial<PickRules>) =>
            recommend(rows, { ...rules, masteryCap: 1, ...opts }).pick!
                .suggestion.championKey;
        expect(at({ favourite: (key) => key === "other" })).toBe("other");
        expect(
            at({
                objective: "learn",
                mastery: (key) => (key === "best" ? 9_000 : 0),
            }),
        ).toBe("other");
    });
});
