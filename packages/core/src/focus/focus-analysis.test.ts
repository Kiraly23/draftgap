import { describe, expect, it } from "bun:test";
import { Role, ROLES } from "../models/Role";
import { Dataset } from "../models/dataset/Dataset";
import { ChampionData } from "../models/dataset/ChampionData";
import {
    ChampionRoleData,
    defaultChampionRoleData,
} from "../models/dataset/ChampionRoleData";
import { AnalyzeDraftConfig } from "../draft/analysis";
import { analyzeFocus, laneVerdict } from "./focus-analysis";

function roleData(
    games: number,
    winrate: number,
    {
        time = [0.5, 0.5, 0.5, 0.5, 0.5],
        damage = { physical: 10000, magic: 0, true: 0 },
    }: {
        time?: number[];
        damage?: ChampionRoleData["damageProfile"];
    } = {},
): ChampionRoleData {
    const data = defaultChampionRoleData();
    data.games = games;
    data.wins = games * winrate;
    data.statsByTime = time.map((w) => ({
        games: games / time.length,
        wins: (games / time.length) * w,
    }));
    data.damageProfile = damage;
    return data;
}

function champion(
    key: string,
    roles: Partial<Record<Role, ChampionRoleData>>,
): ChampionData {
    const statsByRole = {} as ChampionData["statsByRole"];
    for (const role of ROLES) {
        statsByRole[role] = roles[role] ?? defaultChampionRoleData();
    }
    return { id: `C${key}`, key, name: `C${key}`, i18n: {}, statsByRole };
}

function pair(
    data: Record<string, ChampionData>,
    kind: "matchup" | "synergy",
    [keyA, roleA]: [string, Role],
    [keyB, roleB]: [string, Role],
    games: number,
    winrate: number,
) {
    data[keyA].statsByRole[roleA][kind][roleB][keyB] = {
        championKey: keyB,
        games,
        wins: games * winrate,
    };
    const reverse = kind === "matchup" ? 1 - winrate : winrate;
    data[keyB].statsByRole[roleB][kind][roleA][keyA] = {
        championKey: keyA,
        games,
        wins: games * reverse,
    };
}

const FOCUS = "1";
const LANE_OPPONENT = "2";
const ENEMY_JUNGLER = "3";
const ALLY_JUNGLER = "4";
const ENEMY_MAGE = "5";
const RARE_PICK = "6";

function createDataset(): Dataset {
    const data: Record<string, ChampionData> = {
        [FOCUS]: champion(FOCUS, {
            // Strong early, falling off late
            [Role.Top]: roleData(20000, 0.5, {
                time: [0.56, 0.53, 0.5, 0.47, 0.44],
            }),
        }),
        [LANE_OPPONENT]: champion(LANE_OPPONENT, {
            [Role.Top]: roleData(20000, 0.5, {
                damage: { physical: 1000, magic: 20000, true: 0 },
            }),
        }),
        [ENEMY_JUNGLER]: champion(ENEMY_JUNGLER, {
            [Role.Jungle]: roleData(20000, 0.5, {
                damage: { physical: 20000, magic: 0, true: 0 },
            }),
        }),
        [ALLY_JUNGLER]: champion(ALLY_JUNGLER, {
            [Role.Jungle]: roleData(20000, 0.5),
        }),
        [ENEMY_MAGE]: champion(ENEMY_MAGE, {
            [Role.Middle]: roleData(20000, 0.5, {
                damage: { physical: 0, magic: 20000, true: 0 },
            }),
        }),
        // Far below any minimum-games filter
        [RARE_PICK]: champion(RARE_PICK, {
            [Role.Top]: roleData(300, 0.5),
        }),
    };

    pair(data, "matchup", [FOCUS, Role.Top], [LANE_OPPONENT, Role.Top], 5000, 0.56);
    pair(data, "matchup", [FOCUS, Role.Top], [ENEMY_JUNGLER, Role.Jungle], 5000, 0.44);
    pair(data, "matchup", [FOCUS, Role.Top], [ENEMY_MAGE, Role.Middle], 5000, 0.52);
    pair(data, "synergy", [FOCUS, Role.Top], [ALLY_JUNGLER, Role.Jungle], 5000, 0.55);

    return {
        version: "test",
        date: new Date(0).toISOString(),
        championData: data,
        itemData: {},
        runeData: {},
        runePathData: {},
        statShardData: {},
        summonerSpellData: {},
    } as Dataset;
}

const dataset = createDataset();
const config: AnalyzeDraftConfig = {
    ignoreChampionWinrates: false,
    riskLevel: "medium",
    minGames: 1000,
};
const focus = { championKey: FOCUS, role: Role.Top };

const analyze = (
    ally: [Role, string][],
    enemy: [Role, string][],
    champion = focus,
) =>
    analyzeFocus(
        dataset,
        dataset,
        champion,
        new Map(ally),
        new Map(enemy),
        config,
    );

describe("analyzeFocus", () => {
    it("evaluates the focus champion even once it is locked in", () => {
        const result = analyze(
            [
                [Role.Top, FOCUS],
                [Role.Jungle, ALLY_JUNGLER],
            ],
            [[Role.Top, LANE_OPPONENT]],
        )!;

        expect(result.suggestion.championKey).toBe(FOCUS);
        expect(result.allies.map((a) => a.otherChampionKey)).toEqual([
            ALLY_JUNGLER,
        ]);
    });

    it("cannot be played once the enemy has taken it", () => {
        expect(analyze([], [[Role.Top, FOCUS]])).toBeUndefined();
    });

    it("cannot be played when an ally holds its role", () => {
        expect(analyze([[Role.Top, ALLY_JUNGLER]], [])).toBeUndefined();
    });

    it("keeps the lane apart from the other threats", () => {
        const result = analyze(
            [],
            [
                [Role.Top, LANE_OPPONENT],
                [Role.Jungle, ENEMY_JUNGLER],
                [Role.Middle, ENEMY_MAGE],
            ],
        )!;

        expect(result.lane?.otherChampionKey).toBe(LANE_OPPONENT);
        expect(result.lane!.winrate).toBeGreaterThan(0.5);
        // The most harmful first
        expect(result.threats.map((t) => t.otherChampionKey)).toEqual([
            ENEMY_JUNGLER,
            ENEMY_MAGE,
        ]);
    });

    it("has no lane until the lane opponent is known", () => {
        const result = analyze([], [[Role.Jungle, ENEMY_JUNGLER]])!;

        expect(result.lane).toBeUndefined();
        expect(result.threats).toHaveLength(1);
    });

    it("says to play early a champion whose results fade with game length", () => {
        const result = analyze([], [])!;

        expect(result.timing.verdict).toBe("early");
        expect(result.timing.lead[0]).toBeGreaterThan(
            result.timing.lead[result.timing.lead.length - 1],
        );
    });

    it("reads the lane opponent's damage apart from the team's", () => {
        const result = analyze(
            [],
            [
                [Role.Top, LANE_OPPONENT],
                [Role.Jungle, ENEMY_JUNGLER],
            ],
        )!;

        expect(result.resistance!.lane!.magic).toBeGreaterThan(0.9);
        // 21 000 physical out of 41 000
        expect(result.resistance!.team.physical).toBeCloseTo(21 / 41, 5);
    });

    it("analyses a focus champion too rare for the suggestion filter", () => {
        const result = analyze([], [], {
            championKey: RARE_PICK,
            role: Role.Top,
        });

        expect(result?.suggestion.championKey).toBe(RARE_PICK);
    });
});

describe("laneVerdict", () => {
    it("calls a lane lost by gold lost, whatever the winrate", () => {
        expect(laneVerdict(0.52, -600)).toBe("lane-lost");
    });

    it("flags a lane won at 15 that still loses the game", () => {
        expect(laneVerdict(0.46, 800)).toBe("lane-won-game-lost");
        expect(laneVerdict(0.55, 800)).toBe("lane-won");
    });

    it("falls back to the winrate when the lane is not decided", () => {
        expect(laneVerdict(0.47, 100)).toBe("hard");
        expect(laneVerdict(0.53)).toBe("good");
        expect(laneVerdict(0.505)).toBe("even");
    });
});
