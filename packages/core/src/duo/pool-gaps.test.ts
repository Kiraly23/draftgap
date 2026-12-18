import { describe, expect, it } from "bun:test";
import { Role } from "../models/Role";
import { Dataset } from "../models/dataset/Dataset";
import { ChampionData } from "../models/dataset/ChampionData";
import { defaultChampionRoleData } from "../models/dataset/ChampionRoleData";
import { PoolData } from "./duo";
import { FACED_ROLES, NOTICEABLE_GAIN, poolGaps } from "./pool-gaps";

type Line = { role: Role; games: number; winrate: number };

function dataset(champions: Record<string, Line[]>): Dataset {
    const championData: Record<string, ChampionData> = {};
    for (const [key, lines] of Object.entries(champions)) {
        const statsByRole = Object.fromEntries(
            [0, 1, 2, 3, 4].map((role) => [role, defaultChampionRoleData()]),
        ) as ChampionData["statsByRole"];
        for (const line of lines) {
            statsByRole[line.role].games = line.games;
            statsByRole[line.role].wins = line.games * line.winrate;
        }
        championData[key] = {
            id: `C${key}`,
            key,
            name: `C${key}`,
            i18n: {},
            statsByRole,
        };
    }
    return {
        version: "test",
        date: new Date(0).toISOString(),
        championData,
        itemData: {},
        runeData: {},
        runePathData: {},
        statShardData: {},
        summonerSpellData: {},
    };
}

function matchup(
    data: Dataset,
    ally: [Role, string],
    enemy: [Role, string],
    games: number,
    winrate: number,
) {
    const [allyRole, allyKey] = ally;
    const [enemyRole, enemyKey] = enemy;
    data.championData[allyKey].statsByRole[allyRole].matchup[enemyRole][
        enemyKey
    ] = { championKey: enemyKey, games, wins: games * winrate };
    data.championData[enemyKey].statsByRole[enemyRole].matchup[allyRole][
        allyKey
    ] = { championKey: allyKey, games, wins: games * (1 - winrate) };
}

const priors = {
    champion: 1000,
    duo: 1000,
    laneMatchup: 1000,
    crossMatchup: 1000,
};

/**
 * Junglers: "1" and "2" yours, "3" a candidate, "10" and "11" the enemy's,
 * "10" picked three times as often. Every winrate at 50 %, matchups aside.
 */
function jungle() {
    const lines: Record<string, Line[]> = {
        "1": [{ role: 1, games: 100_000, winrate: 0.5 }],
        "2": [{ role: 1, games: 100_000, winrate: 0.5 }],
        "3": [{ role: 1, games: 100_000, winrate: 0.5 }],
        "10": [{ role: 1, games: 300_000, winrate: 0.5 }],
        "11": [{ role: 1, games: 100_000, winrate: 0.5 }],
    };
    const month = dataset(lines);
    const patch = dataset(lines);
    return { month, patch };
}

const data = (d: { month: Dataset; patch: Dataset }): PoolData => ({
    ...d,
    priors,
});

describe("poolGaps", () => {
    it("faces the enemy bottom and support from bottom, the jungler from jungle", () => {
        expect(FACED_ROLES[3]).toEqual([3, 4]);
        expect(FACED_ROLES[1]).toEqual([1]);
    });

    it("finds the opponent the pool's best answer loses to", () => {
        const d = jungle();
        matchup(d.month, [1, "1"], [1, "10"], 50_000, 0.45);
        matchup(d.month, [1, "2"], [1, "10"], 50_000, 0.47);
        matchup(d.month, [1, "1"], [1, "11"], 50_000, 0.55);

        const gaps = poolGaps(data(d), 1, ["1", "2"])!;
        expect(gaps.holes.map((h) => h.championKey)).toEqual(["10"]);
        // The best answer is the champion that loses the least
        expect(gaps.holes[0].best.championKey).toBe("2");
        expect(gaps.holes[0].winrate).toBeLessThan(0.5);
        expect(gaps.weakest[0].championKey).toBe("10");
    });

    it("proposes the champion that fills the hole, weighed by how often", () => {
        const d = jungle();
        matchup(d.month, [1, "1"], [1, "10"], 50_000, 0.45);
        matchup(d.month, [1, "3"], [1, "10"], 50_000, 0.56);

        const gaps = poolGaps(data(d), 1, ["1"], { maxAdditions: 1 })!;
        const [addition] = gaps.additions;
        expect(addition.championKey).toBe("3");
        expect(addition.fills).toEqual(["10"]);
        // Used against "10" only: 3 of the 7 junglers' picks, all counted
        expect(addition.usage).toBeCloseTo(3 / 7, 5);
        expect(addition.gain).toBeGreaterThan(NOTICEABLE_GAIN);
        expect(addition.significant).toBe(true);
    });

    it("proposes nothing a pool already answers as well", () => {
        const d = jungle();
        const gaps = poolGaps(data(d), 1, ["1", "2"])!;
        expect(gaps.holes).toEqual([]);
        expect(gaps.additions).toEqual([]);
        expect(gaps.poolWinrate).toBeCloseTo(0.5, 3);
    });

    it("counts a candidate's own strength, all lanes long", () => {
        const lines: Record<string, Line[]> = {
            "1": [{ role: 1, games: 100_000, winrate: 0.5 }],
            "3": [{ role: 1, games: 100_000, winrate: 0.53 }],
            "10": [{ role: 1, games: 100_000, winrate: 0.5 }],
        };
        const d = { month: dataset(lines), patch: dataset(lines) };
        const [addition] = poolGaps(data(d), 1, ["1"])!.additions;
        expect(addition.championKey).toBe("3");
        // Every lane but its own mirror
        expect(addition.usage).toBeCloseTo(2 / 3, 5);
        expect(addition.gain).toBeGreaterThan(0.02);
    });

    it("keeps only the transferable strength of a rare candidate", () => {
        const lines: Record<string, Line[]> = {
            "1": [{ role: 1, games: 99_000, winrate: 0.5 }],
            "3": [{ role: 1, games: 1_000, winrate: 0.6 }],
            "10": [{ role: 1, games: 100_000, winrate: 0.5 }],
        };
        const d = { month: dataset(lines), patch: dataset(lines) };
        const full = poolGaps(data(d), 1, ["1"])!.additions[0].gain;
        const kept = poolGaps(data(d), 1, ["1"], { pickrateHalf: 0.02 })!
            .additions[0].gain;
        expect(kept).toBeLessThan(full / 2);
    });

    it("plays an average pick into the mirror of a one-champion pool", () => {
        const d = jungle();
        // "1" is also the enemy's most played: no answer from the pool there
        d.patch.championData["1"].statsByRole[1].games = 400_000;
        d.patch.championData["1"].statsByRole[1].wins = 200_000;
        const gaps = poolGaps(data(d), 1, ["1"])!;
        expect(gaps.additions).toEqual([]);
    });

    it("needs a pool the dataset knows in the role", () => {
        const d = jungle();
        expect(poolGaps(data(d), 1, [])).toBeUndefined();
        expect(poolGaps(data(d), 1, ["999"])).toBeUndefined();
    });

    it("faces two roles from bottom, both counted in a lane", () => {
        const lines: Record<string, Line[]> = {
            "1": [{ role: 3, games: 100_000, winrate: 0.5 }],
            "3": [{ role: 3, games: 100_000, winrate: 0.5 }],
            "10": [{ role: 3, games: 100_000, winrate: 0.5 }],
            "20": [{ role: 4, games: 100_000, winrate: 0.5 }],
        };
        const d = { month: dataset(lines), patch: dataset(lines) };
        matchup(d.month, [3, "1"], [4, "20"], 50_000, 0.44);
        const gaps = poolGaps(data(d), 3, ["1"])!;
        expect(gaps.holes.map((h) => [h.championKey, h.role])).toEqual([
            ["20", 4],
        ]);
        expect(gaps.additions[0].championKey).toBe("3");
        expect(gaps.additions[0].fills).toEqual(["20"]);
    });
});
