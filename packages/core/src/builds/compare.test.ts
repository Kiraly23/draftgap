import { describe, expect, it } from "bun:test";
import { AnalyzeDraftConfig } from "../draft/analysis";
import { transferableShare } from "../draft/pickrate";
import {
    FullBuildDataset,
    PartialBuildDataset,
} from "../models/build/BuildDataset";
import { Dataset } from "../models/dataset/Dataset";
import { Role } from "../models/Role";
import { analyzeBuild } from "./analysis";
import { compareBuild, compareChoices } from "./compare";
import { EntityAnalysisResult, analyzeEntity } from "./entity-analysis";

const result = (totalRating: number, stdError: number) =>
    ({ totalRating, stdError }) as EntityAnalysisResult;

describe("compareChoices", () => {
    const stats = {
        common: { wins: 5500, games: 10000 },
        rare: { wins: 120, games: 200 },
        worse: { wins: 2400, games: 5000 },
    };

    it("reads every choice against the most played one", () => {
        const comparisons = compareChoices(
            {
                common: result(10, 5),
                rare: result(14, 5),
                worse: result(-30, 5),
            },
            stats,
            15200,
            0,
        );

        expect(comparisons.common).toEqual({
            delta: 0,
            stdError: 0,
            isReference: true,
            tied: false,
        });
        expect(comparisons.rare.delta).toBeCloseTo(4);
        expect(comparisons.rare.stdError).toBeCloseTo(Math.hypot(5, 5));
        expect(comparisons.worse.delta).toBeCloseTo(-40);
    });

    it("counts a lead only beyond twice its uncertainty", () => {
        const comparisons = compareChoices(
            {
                common: result(0, 6),
                rare: result(15, 8),
                worse: result(-40, 6),
            },
            stats,
            15200,
            0,
        );

        // 15 against 2 × 10
        expect(comparisons.rare.tied).toBe(true);
        // 40 against 2 × 8.5
        expect(comparisons.worse.tied).toBe(false);
    });

    it("discounts a rare choice's lead by its pickrate, never a deficit", () => {
        const comparisons = compareChoices(
            {
                common: result(0, 1),
                rare: result(30, 1),
                worse: result(-30, 1),
            },
            stats,
            10000,
            0.02,
        );

        // 200 games out of 10000: a 2% pickrate keeps half of the lead
        const share = transferableShare(0.02, 0.02);
        expect(share).toBeCloseTo(0.5);
        expect(comparisons.rare.delta).toBeCloseTo(30 * share);
        expect(comparisons.rare.stdError).toBeCloseTo(Math.SQRT2);
        expect(comparisons.rare.tied).toBe(false);
        expect(comparisons.worse.delta).toBeCloseTo(-30);
    });

    it("needs a rare choice's lead to stand out after its discount", () => {
        // A clear lead of 10 for 0.1% of the games keeps a twentieth of it,
        // which the noise covers
        const comparisons = compareChoices(
            {
                common: result(0, 2),
                rare: result(10, 1),
            },
            {
                common: { wins: 5000, games: 10000 },
                rare: { wins: 6, games: 10 },
            },
            10000,
            0.02,
        );
        expect(comparisons.rare.delta).toBeLessThan(1);
        expect(comparisons.rare.tied).toBe(true);
    });

    it("leaves out a choice nobody made", () => {
        const comparisons = compareChoices(
            { common: result(0, 1), ghost: result(50, 1) },
            { common: { wins: 50, games: 100 }, ghost: { wins: 0, games: 0 } },
            100,
            0,
        );
        expect(comparisons.ghost).toBeUndefined();
    });
});

describe("analyzeEntity uncertainty", () => {
    const config = { riskLevel: "medium" } as AnalyzeDraftConfig;
    const dataset = (games: number) =>
        ({
            wins: 50_000,
            games: 100_000,
            items: {
                boots: { 1: { wins: games * 0.55, games } },
            },
            matchups: [],
        }) as unknown as FullBuildDataset;
    const uncertainty = (games: number) =>
        analyzeEntity(
            dataset(games),
            dataset(games * 3),
            config,
            (d, id: number) => d.items.boots[id],
            1,
        ).stdError;

    it("shrinks as the choice gathers games", () => {
        expect(uncertainty(100)).toBeGreaterThan(uncertainty(1000));
        expect(uncertainty(1000)).toBeGreaterThan(uncertainty(100_000));
        expect(uncertainty(100_000)).toBeGreaterThan(0);
    });
});

describe("compareBuild", () => {
    const dataset = {
        runeData: {
            1: { id: 1, pathId: 10, slot: 0 },
            2: { id: 2, pathId: 20, slot: 0 },
            3: { id: 3, pathId: 10, slot: 1 },
            4: { id: 4, pathId: 20, slot: 1 },
        },
    } as unknown as Dataset;

    const build = (runeGames: Record<number, number>) => {
        const runes = Object.fromEntries(
            Object.entries(runeGames).map(([id, games]) => [
                id,
                { wins: games / 2, games },
            ]),
        );
        const partial = {
            championKey: "1",
            role: Role.Bottom,
            wins: 500,
            games: 1000,
            runes: {
                primary: runes,
                secondary: {},
                shards: { offense: {}, defense: {}, flex: {} },
            },
            items: { boots: {}, startingSets: {}, sets: {}, statsByOrder: [] },
            summonerSpells: {},
            skills: { order: {}, level: [] },
        } as unknown as PartialBuildDataset;
        const full = { ...partial, matchups: [] } as FullBuildDataset;
        const analysis = analyzeBuild(dataset, dataset, partial, full, {
            riskLevel: "medium",
        } as AnalyzeDraftConfig);
        return compareBuild(dataset, partial, analysis, 0);
    };

    it("puts keystones against each other across paths, other runes within their path's slot", () => {
        const comparison = build({ 1: 900, 2: 100, 3: 300, 4: 50 });

        // One keystone reference for both paths
        expect(comparison.runes.primary["1"].isReference).toBe(true);
        expect(comparison.runes.primary["2"].isReference).toBe(false);
        // Each path's first slot has its own reference
        expect(comparison.runes.primary["3"].isReference).toBe(true);
        expect(comparison.runes.primary["4"].isReference).toBe(true);
    });
});
