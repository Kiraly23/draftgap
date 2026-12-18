import { describe, expect, it } from "bun:test";
import { Role } from "../models/Role";
import { Dataset } from "../models/dataset/Dataset";
import { ChampionData } from "../models/dataset/ChampionData";
import { defaultChampionRoleData } from "../models/dataset/ChampionRoleData";
import { AnalyzeDraftConfig } from "./analysis";
import { BLIND_EXPOSURE, counterRisk, pickOrder } from "./pick-order";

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

const config: AnalyzeDraftConfig = {
    ignoreChampionWinrates: false,
    riskLevel: "medium",
    minGames: 0,
};

describe("pickOrder", () => {
    it("blinds the jungle and keeps the marksman for last on an open draft", () => {
        const advice = pickOrder([Role.Bottom, Role.Jungle], []);
        expect(advice.blindFirst).toBe(Role.Jungle);
        expect(advice.keepLast).toBe(Role.Bottom);
        expect(advice.gap).toBeCloseTo(2.09 + 1.88 - 2.43, 6);
        expect(advice.roles[1].from).toEqual([Role.Bottom, Role.Support]);
    });

    it("calls the two even once the enemy support has picked", () => {
        const advice = pickOrder([Role.Bottom, Role.Jungle], [Role.Support]);
        expect(advice.tied).toBe(true);
        expect(advice.blindFirst).toBeUndefined();
        expect(advice.roles.find((r) => r.role === Role.Bottom)!.points).toBe(
            BLIND_EXPOSURE[Role.Bottom][Role.Bottom],
        );
    });

    it("counts a role whose opponents have all picked as exposed to nothing", () => {
        const advice = pickOrder(
            [Role.Top, Role.Jungle],
            [Role.Jungle, Role.Middle],
        );
        expect(advice.roles[0]).toEqual({
            role: Role.Jungle,
            points: 0,
            from: [],
        });
        expect(advice.keepLast).toBe(Role.Top);
    });

    it("has no order to give for a single open role", () => {
        const advice = pickOrder([Role.Bottom], []);
        expect(advice.tied).toBe(true);
        expect(advice.roles).toHaveLength(1);
    });
});

describe("counterRisk", () => {
    const bot = (games: number, winrate: number): Line[] => [
        { role: Role.Bottom, games, winrate },
    ];
    const sup = (games: number, winrate: number): Line[] => [
        { role: Role.Support, games, winrate },
    ];

    function data() {
        const d = dataset({
            "1": bot(50000, 0.5),
            "2": bot(50000, 0.5),
            "3": bot(50000, 0.5),
            "4": sup(50000, 0.5),
            "5": sup(50000, 0.5),
        });
        matchup(d, [Role.Bottom, "1"], [Role.Bottom, "2"], 20000, 0.45);
        matchup(d, [Role.Bottom, "1"], [Role.Support, "4"], 20000, 0.47);
        return d;
    }

    it("names the worst plausible picks still to come, the worst first", () => {
        const risk = counterRisk(data(), "1", Role.Bottom, [], config);
        expect(risk.counters.map((c) => c.championKey)).toEqual([
            "2",
            "4",
            // The rest are even
            risk.counters[2].championKey,
        ]);
        expect(risk.counters[0].rating).toBeLessThan(risk.counters[1].rating);
        expect(risk.risk).toBeGreaterThan(0);
    });

    it("leaves out the roles that have picked and the champions gone", () => {
        const risk = counterRisk(
            data(),
            "1",
            Role.Bottom,
            [Role.Bottom],
            config,
            ["5"],
        );
        expect(risk.counters.map((c) => c.championKey)).toEqual(["4"]);
    });

    it("is empty when nothing can pick into it", () => {
        const risk = counterRisk(
            data(),
            "1",
            Role.Bottom,
            [Role.Bottom, Role.Support],
            config,
        );
        expect(risk).toEqual({ counters: [], risk: 0 });
    });
});
