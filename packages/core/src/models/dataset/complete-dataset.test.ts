import { describe, expect, test } from "bun:test";
import { completeDataset } from "./complete-dataset";
import { defaultChampionRoleData } from "./ChampionRoleData";
import { ROLES } from "../Role";
import type { Dataset } from "./Dataset";

function dataset(games: Record<string, number[]>) {
    return {
        version: "1",
        championData: Object.fromEntries(
            Object.entries(games).map(([key, byRole]) => [
                key,
                {
                    key,
                    id: key,
                    name: key,
                    i18n: {},
                    statsByRole: Object.fromEntries(
                        ROLES.map((role, i) => [
                            role,
                            {
                                ...defaultChampionRoleData(),
                                games: byRole[i],
                                wins: byRole[i] * 0.52,
                            },
                        ]),
                    ),
                },
            ]),
        ),
    } as unknown as Dataset;
}
const month = dataset({
    a: [10_000, 0, 0, 0, 0],
    b: [0, 20_000, 0, 0, 100],
    c: [0, 0, 5_000, 0, 0],
});

describe("completeDataset", () => {
    test("stands in for a champion the collection missed", () => {
        const patch = dataset({
            a: [4_000, 0, 0, 0, 0],
            b: [0, 8_000, 0, 0, 40],
        });
        const { championData } = completeDataset(patch, month);
        const { games, wins } = championData.c.statsByRole[ROLES[2]];
        expect(games).toBeCloseTo(2_000);
        expect(wins / games).toBeCloseTo(0.52);
        expect(championData.a).toBe(patch.championData.a);
    });

    test("fills a role lost, not one nobody plays", () => {
        const patch = dataset({
            a: [4_000, 0, 0, 0, 0],
            b: [0, 0, 0, 0, 0],
            c: [0, 0, 2_000, 0, 0],
        });
        const { statsByRole } = completeDataset(patch, month).championData.b;
        expect(statsByRole[ROLES[1]].games).toBeCloseTo(8_000);
        expect(statsByRole[ROLES[4]].games).toBe(0);
    });

    test("leaves a complete patch alone", () => {
        const patch = dataset({
            a: [4_000, 0, 0, 0, 0],
            b: [0, 8_000, 0, 0, 40],
            c: [0, 0, 2_000, 0, 0],
        });
        expect(completeDataset(patch, month)).toBe(patch);
    });
});
