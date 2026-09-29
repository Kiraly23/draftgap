import { describe, expect, it } from "bun:test";
import { Role } from "../models/Role";
import { dpmPatches, laneBenchmarkFromDpm } from "./dpm";

const keyById = (id: string) =>
    ({ Darius: "122", Irelia: "39" })[id] as string | undefined;

describe("laneBenchmarkFromDpm", () => {
    it("reads the champion's lead and each lane matchup's", () => {
        const benchmark = laneBenchmarkFromDpm(
            {
                goldDiffAt15: 324,
                xpDiffAt15: 418,
                csDiffAt15: 6.7,
                enemyMatchups: {
                    TOP: [
                        {
                            championName: "Irelia",
                            count: 1630,
                            goldDiffAt15: -994,
                            xpDiffAt15: -463,
                            csDiffAt15: -9,
                            firstToHitLevel2: 41.2,
                        },
                        // Not a champion we know
                        { championName: "Unknown", count: 10, goldDiffAt15: 1, xpDiffAt15: 1, csDiffAt15: 1 },
                        // No lane figures
                        { championName: "Darius", count: 500, goldDiffAt15: null },
                    ],
                    // Another role's matchups are not the lane
                    JUNGLE: [{ championName: "Darius", count: 99, goldDiffAt15: 5, xpDiffAt15: 5, csDiffAt15: 5 }],
                },
            },
            Role.Top,
            keyById,
        )!;

        expect(benchmark.overall).toEqual({ gold: 324, xp: 418, cs: 6.7 });
        expect(Object.keys(benchmark.byOpponent)).toEqual(["39"]);
        expect(benchmark.byOpponent["39"]).toEqual({
            gold: -994,
            xp: -463,
            cs: -9,
            games: 1630,
            firstToLevel2: 41.2,
        });
        // Every lane game counts toward the sample, named or not
        expect(benchmark.games).toBe(2140);
    });

    it("has nothing to offer on a patch without lane figures", () => {
        expect(
            laneBenchmarkFromDpm({ goldDiffAt15: null }, Role.Top, keyById),
        ).toBeUndefined();
    });

    it("reads the support's matchups under dpm.lol's name for the role", () => {
        const benchmark = laneBenchmarkFromDpm(
            {
                goldDiffAt15: 0,
                xpDiffAt15: 0,
                csDiffAt15: 0,
                enemyMatchups: {
                    UTILITY: [{ championName: "Darius", count: 300, goldDiffAt15: 1, xpDiffAt15: 2, csDiffAt15: 3 }],
                },
            },
            Role.Support,
            keyById,
        )!;

        expect(benchmark.byOpponent["122"].xp).toBe(2);
    });
});

describe("dpmPatches", () => {
    it("falls back to the previous patch", () => {
        expect(dpmPatches("16.19.1")).toEqual(["16.19", "16.18"]);
    });

    it("has no previous patch to offer at the start of a season", () => {
        expect(dpmPatches("17.1.1")).toEqual(["17.1"]);
    });

    it("gives up on a version it cannot read", () => {
        expect(dpmPatches("30")).toEqual([]);
    });
});
