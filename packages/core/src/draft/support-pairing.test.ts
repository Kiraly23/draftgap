import { describe, expect, it } from "bun:test";
import { Role } from "../models/Role";
import { Dataset } from "../models/dataset/Dataset";
import { ChampionData } from "../models/dataset/ChampionData";
import { defaultChampionRoleData } from "../models/dataset/ChampionRoleData";
import { AnalyzeDraftConfig } from "./analysis";
import {
    rangeThreshold,
    supportPairing,
    tiedWithBest,
} from "./support-pairing";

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

/** Sets how two champions do together, both ways round. */
function synergy(
    data: Dataset,
    a: [Role, string],
    b: [Role, string],
    games: number,
    winrate: number,
) {
    data.championData[a[1]].statsByRole[a[0]].synergy[b[0]][b[1]] = {
        championKey: b[1],
        games,
        wins: games * winrate,
    };
    data.championData[b[1]].statsByRole[b[0]].synergy[a[0]][a[1]] = {
        championKey: a[1],
        games,
        wins: games * winrate,
    };
}

function matchup(
    data: Dataset,
    ally: [Role, string],
    enemy: [Role, string],
    games: number,
    winrate: number,
) {
    data.championData[ally[1]].statsByRole[ally[0]].matchup[enemy[0]][
        enemy[1]
    ] = { championKey: enemy[1], games, wins: games * winrate };
    data.championData[enemy[1]].statsByRole[enemy[0]].matchup[ally[0]][
        ally[1]
    ] = { championKey: ally[1], games, wins: games * (1 - winrate) };
}

const config: AnalyzeDraftConfig = {
    ignoreChampionWinrates: false,
    riskLevel: "medium",
    minGames: 0,
};

const adc = (games = 100_000): Line[] => [
    { role: Role.Bottom, games, winrate: 0.5 },
];
const sup = (games = 100_000): Line[] => [
    { role: Role.Support, games, winrate: 0.5 },
];

describe("rangeThreshold", () => {
    it("is 1.96 for two and grows with the count", () => {
        expect(rangeThreshold(1)).toBe(1.96);
        expect(rangeThreshold(2)).toBe(1.96);
        expect(rangeThreshold(4)).toBeCloseTo(2.569, 3);
        expect(rangeThreshold(11)).toBeCloseTo((3.164 + 3.268) / 2, 3);
        expect(rangeThreshold(100)).toBe(3.892);
    });
});

describe("supportPairing", () => {
    it("ranks marksmen by their synergy with the support", () => {
        const data = dataset({
            S: sup(),
            A: adc(),
            B: adc(),
            C: adc(),
        });
        synergy(data, [Role.Bottom, "A"], [Role.Support, "S"], 40_000, 0.53);
        synergy(data, [Role.Bottom, "B"], [Role.Support, "S"], 40_000, 0.5);
        synergy(data, [Role.Bottom, "C"], [Role.Support, "S"], 40_000, 0.47);

        const result = supportPairing(
            data,
            data,
            "S",
            Role.Support,
            new Map(),
            config,
        )!;
        expect(result.role).toBe(Role.Bottom);
        expect(result.candidates.map((c) => c.championKey)).toEqual([
            "A",
            "B",
            "C",
        ]);
        expect(result.candidates[0].synergy).toBeGreaterThan(0);
        expect(result.candidates[0].lane).toBeUndefined();
        expect(result.matters).toBe(true);
        expect(result.versusLane).toBe(false);
    });

    it("adds each one's own strength, all of it for the pool", () => {
        const data = dataset({
            S: sup(),
            // Strong but rare: only part of it carries over
            A: [{ role: Role.Bottom, games: 4_000, winrate: 0.56 }],
            B: [{ role: Role.Bottom, games: 196_000, winrate: 0.5 }],
        });
        synergy(data, [Role.Bottom, "A"], [Role.Support, "S"], 2_000, 0.5);
        synergy(data, [Role.Bottom, "B"], [Role.Support, "S"], 40_000, 0.52);
        const half = { ...config, pickrateHalf: 0.02 };

        const any = supportPairing(
            data,
            data,
            "S",
            Role.Support,
            new Map(),
            half,
        )!;
        const a = any.candidates.find((c) => c.championKey === "A")!;
        expect(a.strength).toBeGreaterThan(0);
        expect(a.rating).toBeCloseTo(a.strength + a.synergy, 10);

        const mine = supportPairing(
            data,
            data,
            "S",
            Role.Support,
            new Map(),
            half,
            { among: ["A", "B"] },
        )!;
        const own = mine.candidates.find((c) => c.championKey === "A")!;
        expect(own.strength).toBeGreaterThan(a.strength * 1.2);

        const ignored = supportPairing(
            data,
            data,
            "S",
            Role.Support,
            new Map(),
            {
                ...half,
                ignoreChampionWinrates: true,
            },
        )!;
        expect(ignored.candidates.every((c) => c.strength === 0)).toBe(true);
        expect(ignored.candidates[0].championKey).toBe("B");
    });

    it("calls a small gap over few games noise", () => {
        const data = dataset({ S: sup(), A: adc(), B: adc() });
        synergy(data, [Role.Bottom, "A"], [Role.Support, "S"], 500, 0.52);
        synergy(data, [Role.Bottom, "B"], [Role.Support, "S"], 500, 0.49);

        const result = supportPairing(
            data,
            data,
            "S",
            Role.Support,
            new Map(),
            config,
        )!;
        expect(result.candidates[0].championKey).toBe("A");
        expect(result.matters).toBe(false);
        expect(tiedWithBest(result, result.candidates[1])).toBe(true);
    });

    it("keeps to the pool given and leaves out what is taken", () => {
        const data = dataset({ S: sup(), A: adc(), B: adc(), C: adc() });
        const result = supportPairing(
            data,
            data,
            "S",
            Role.Support,
            new Map(),
            config,
            { among: ["A", "B", "Z"], unavailable: ["B"] },
        )!;
        expect(result.candidates.map((c) => c.championKey)).toEqual(["A"]);
        expect(result.matters).toBe(false);
    });

    it("leaves out champions never played in the role", () => {
        const data = dataset({ S: sup(), A: adc(), M: sup() });
        const result = supportPairing(
            data,
            data,
            "S",
            Role.Support,
            new Map(),
            config,
            { among: ["A", "M"] },
        )!;
        expect(result.candidates.map((c) => c.championKey)).toEqual(["A"]);
    });

    it("counts the matchups against the enemy bottom lane", () => {
        const data = dataset({
            S: sup(),
            A: adc(),
            B: adc(),
            E: adc(),
            F: sup(),
        });
        synergy(data, [Role.Bottom, "A"], [Role.Support, "S"], 40_000, 0.51);
        synergy(data, [Role.Bottom, "B"], [Role.Support, "S"], 40_000, 0.5);
        // B crushes their marksman, A is crushed
        matchup(data, [Role.Bottom, "B"], [Role.Bottom, "E"], 20_000, 0.56);
        matchup(data, [Role.Bottom, "A"], [Role.Bottom, "E"], 20_000, 0.44);

        const enemy = new Map([
            [Role.Bottom, "E"],
            [Role.Support, "F"],
        ]);
        const result = supportPairing(
            data,
            data,
            "S",
            Role.Support,
            enemy,
            config,
        )!;
        expect(result.versusLane).toBe(true);
        expect(result.candidates[0].championKey).toBe("B");
        expect(result.candidates[0].lane).toBeGreaterThan(0);
        const a = result.candidates.find((c) => c.championKey === "A")!;
        expect(a.synergy).toBeGreaterThan(result.candidates[0].synergy);
        expect(a.rating).toBeCloseTo(a.strength + a.synergy + a.lane!, 10);
    });

    it("names supports for a marksman, among the plausible ones", () => {
        const data = dataset({
            A: adc(),
            S: sup(100_000),
            T: sup(100_000),
            // Under 1 % of support games: left out without a pool
            R: sup(500),
        });
        synergy(data, [Role.Bottom, "A"], [Role.Support, "T"], 40_000, 0.53);
        synergy(data, [Role.Bottom, "A"], [Role.Support, "R"], 400, 0.7);

        const result = supportPairing(
            data,
            data,
            "A",
            Role.Bottom,
            new Map(),
            config,
        )!;
        expect(result.role).toBe(Role.Support);
        expect(result.candidates.map((c) => c.championKey)).toEqual(["T", "S"]);
    });

    it("is undefined outside the bottom lane or with nobody to name", () => {
        const data = dataset({ S: sup() });
        expect(
            supportPairing(data, data, "S", Role.Middle, new Map(), config),
        ).toBeUndefined();
        expect(
            supportPairing(data, data, "S", Role.Support, new Map(), config),
        ).toBeUndefined();
        expect(
            supportPairing(data, data, "X", Role.Support, new Map(), config),
        ).toBeUndefined();
    });
});

describe("supportPairing between jungle and marksman", () => {
    const jgl = (games = 100_000): Line[] => [
        { role: Role.Jungle, games, winrate: 0.5 },
    ];

    it("ranks marksmen by their synergy with the jungler", () => {
        const data = dataset({ J: jgl(), A: adc(), B: adc() });
        synergy(data, [Role.Bottom, "A"], [Role.Jungle, "J"], 40_000, 0.47);
        synergy(data, [Role.Bottom, "B"], [Role.Jungle, "J"], 40_000, 0.53);
        const result = supportPairing(
            data,
            data,
            "J",
            Role.Jungle,
            new Map(),
            config,
            { role: Role.Bottom },
        )!;
        expect(result.role).toBe(Role.Bottom);
        expect(result.candidates.map((c) => c.championKey)).toEqual(["B", "A"]);
    });

    it("counts a jungler's matchup against their jungler only", () => {
        const data = dataset({
            A: adc(),
            J: jgl(),
            K: jgl(),
            EJ: jgl(),
            EB: adc(),
        });
        matchup(data, [Role.Jungle, "J"], [Role.Jungle, "EJ"], 40_000, 0.45);
        matchup(data, [Role.Jungle, "K"], [Role.Bottom, "EB"], 40_000, 0.3);
        const result = supportPairing(
            data,
            data,
            "A",
            Role.Bottom,
            new Map([
                [Role.Jungle, "EJ"],
                [Role.Bottom, "EB"],
            ]),
            config,
            { role: Role.Jungle, unavailable: ["EJ"] },
        )!;
        expect(result.versusLane).toBe(true);
        // K's matchup against their marksman is not a lane: K ranks first
        expect(result.candidates.map((c) => c.championKey)).toEqual(["K", "J"]);
        expect(result.candidates[1].lane).toBeLessThan(0);
    });

    it("refuses a pair that is not a duo the app knows", () => {
        const data = dataset({ J: jgl(), A: adc() });
        expect(
            supportPairing(data, data, "J", Role.Jungle, new Map(), config, {
                role: Role.Middle,
            }),
        ).toBeUndefined();
    });
});
