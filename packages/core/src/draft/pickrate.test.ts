import { describe, expect, it } from "bun:test";
import { Role } from "../models/Role";
import { Dataset } from "../models/dataset/Dataset";
import { defaultChampionRoleData } from "../models/dataset/ChampionRoleData";
import { rolePickrates, transferableShare } from "./pickrate";

function datasetWith(botGames: Record<string, number>) {
    const championData = Object.fromEntries(
        Object.entries(botGames).map(([key, games]) => {
            const statsByRole = Object.fromEntries(
                [0, 1, 2, 3, 4].map((role) => [role, defaultChampionRoleData()]),
            );
            statsByRole[Role.Bottom].games = games;
            return [key, { key, statsByRole }];
        }),
    );
    return { championData } as unknown as Dataset;
}

describe("rolePickrates", () => {
    it("reads a pickrate the way stats sites do, both teams counted", () => {
        // 1000 bottom-lane games: 2000 bottom players
        const pickrate = rolePickrates(datasetWith({ "1": 1000, "2": 800, "3": 200 }));

        expect(pickrate("1", Role.Bottom)).toBeCloseTo(1);
        expect(pickrate("2", Role.Bottom)).toBeCloseTo(0.8);
        expect(pickrate("3", Role.Bottom)).toBeCloseTo(0.2);
    });

    it("gives 0 to an unknown champion or an empty role", () => {
        const pickrate = rolePickrates(datasetWith({ "1": 1000 }));

        expect(pickrate("9", Role.Bottom)).toBe(0);
        expect(pickrate("1", Role.Top)).toBe(0);
    });
});

describe("transferableShare", () => {
    it("keeps half at the half pickrate, nearly all for a common pick, all when off", () => {
        expect(transferableShare(0.02, 0.02)).toBeCloseTo(0.5);
        expect(transferableShare(0.2, 0.02)).toBeCloseTo(0.909, 3);
        expect(transferableShare(0.005, 0.02)).toBeCloseTo(0.2);
        expect(transferableShare(0.005, 0)).toBe(1);
    });
});
