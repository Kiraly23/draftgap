import { describe, expect, test } from "bun:test";
import { Dataset } from "../models/dataset/Dataset";
import {
    ChampionRoleData,
    defaultChampionRoleData,
} from "../models/dataset/ChampionRoleData";
import { Role } from "../models/Role";
import { AnalyzeDraftConfig } from "./analysis";
import { getDuoSuggestions } from "./duo";

const config: AnalyzeDraftConfig = {
    ignoreChampionWinrates: false,
    riskLevel: "medium",
    minGames: 0,
    usePickBanRateAdjustments: false,
    banRateRatingBonus: 0,
    pickRatePriorScale: 1,
    referencePickRate: 0.05,
};

type ChampSpec = {
    key: string;
    role: Role;
    winrate: number;
    games?: number;
};

function makeDataset(champs: ChampSpec[]): Dataset {
    const championData: Dataset["championData"] = {};
    for (const c of champs) {
        const existing = championData[c.key];
        const statsByRole = existing?.statsByRole ?? {
            0: defaultChampionRoleData(),
            1: defaultChampionRoleData(),
            2: defaultChampionRoleData(),
            3: defaultChampionRoleData(),
            4: defaultChampionRoleData(),
        };
        const games = c.games ?? 10000;
        statsByRole[c.role] = {
            ...statsByRole[c.role],
            games,
            wins: games * c.winrate,
        } satisfies ChampionRoleData;
        championData[c.key] = {
            id: `Champ${c.key}`,
            key: c.key,
            name: `Champ ${c.key}`,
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

function addSynergy(
    dataset: Dataset,
    a: { key: string; role: Role },
    b: { key: string; role: Role },
    games: number,
    winrate: number,
) {
    dataset.championData[a.key]!.statsByRole[a.role].synergy[b.role][b.key] = {
        championKey: b.key,
        games,
        wins: games * winrate,
    };
    dataset.championData[b.key]!.statsByRole[b.role].synergy[a.role][a.key] = {
        championKey: a.key,
        games,
        wins: games * winrate,
    };
}

const BOT = Role.Bottom;
const SUP = Role.Support;

describe("getDuoSuggestions", () => {
    test("ranks the strongest pair from both pools first", () => {
        const ds = makeDataset([
            { key: "1", role: BOT, winrate: 0.53 },
            { key: "2", role: BOT, winrate: 0.48 },
            { key: "3", role: SUP, winrate: 0.52 },
            { key: "4", role: SUP, winrate: 0.47 },
        ]);

        const result = getDuoSuggestions(ds, ds, new Map(), new Map(), config, {
            me: { role: BOT, pool: ["1", "2"] },
            duo: { role: SUP, pool: ["3", "4"] },
        });

        expect(result.pairs).toHaveLength(4);
        expect(result.pairs[0]!.me.championKey).toBe("1");
        expect(result.pairs[0]!.duo.championKey).toBe("3");
        expect(result.pairs.at(-1)!.me.championKey).toBe("2");
        expect(result.pairs.at(-1)!.duo.championKey).toBe("4");
        for (let i = 1; i < result.pairs.length; i++) {
            expect(result.pairs[i - 1]!.winrate).toBeGreaterThanOrEqual(
                result.pairs[i]!.winrate,
            );
        }
    });

    test("a strong synergy can beat raw champion strength", () => {
        const ds = makeDataset([
            { key: "1", role: BOT, winrate: 0.51 },
            { key: "2", role: BOT, winrate: 0.5 },
            { key: "3", role: SUP, winrate: 0.5 },
        ]);
        addSynergy(
            ds,
            { key: "2", role: BOT },
            { key: "3", role: SUP },
            20000,
            0.58,
        );

        const result = getDuoSuggestions(ds, ds, new Map(), new Map(), config, {
            me: { role: BOT, pool: ["1", "2"] },
            duo: { role: SUP, pool: ["3"] },
        });

        expect(result.pairs[0]!.me.championKey).toBe("2");
        expect(result.pairs[0]!.synergyRating).toBeGreaterThan(0);
    });

    test("skips champions already picked or banned", () => {
        const ds = makeDataset([
            { key: "1", role: BOT, winrate: 0.55 },
            { key: "2", role: BOT, winrate: 0.5 },
            { key: "3", role: SUP, winrate: 0.5 },
            { key: "5", role: Role.Middle, winrate: 0.5 },
        ]);

        const enemy = new Map<Role, string>([[Role.Middle, "5"]]);
        const result = getDuoSuggestions(ds, ds, new Map(), enemy, config, {
            me: { role: BOT, pool: ["1", "2", "5"] },
            duo: { role: SUP, pool: ["3"] },
            bans: ["1"],
        });

        expect(result.pairs.map((p) => p.me.championKey)).toEqual(["2"]);
    });

    test("keeps a champion that is already locked in", () => {
        const ds = makeDataset([
            { key: "1", role: BOT, winrate: 0.55 },
            { key: "2", role: BOT, winrate: 0.5 },
            { key: "3", role: SUP, winrate: 0.5 },
            { key: "4", role: SUP, winrate: 0.53 },
        ]);

        const team = new Map<Role, string>([[BOT, "2"]]);
        const result = getDuoSuggestions(ds, ds, team, new Map(), config, {
            me: { role: BOT, pool: ["1", "2"] },
            duo: { role: SUP, pool: ["3", "4"] },
        });

        expect(result.meLocked).toBe(true);
        expect(result.duoLocked).toBe(false);
        expect(new Set(result.pairs.map((p) => p.me.championKey))).toEqual(
            new Set(["2"]),
        );
        expect(result.pairs[0]!.duo.championKey).toBe("4");
    });

    test("falls back to the best champions of the role when a pool is empty", () => {
        const ds = makeDataset([
            { key: "1", role: BOT, winrate: 0.55 },
            { key: "2", role: BOT, winrate: 0.45 },
            { key: "3", role: SUP, winrate: 0.5 },
        ]);

        const result = getDuoSuggestions(ds, ds, new Map(), new Map(), config, {
            me: { role: BOT, pool: [] },
            duo: { role: SUP, pool: ["3"] },
            autoPoolSize: 1,
        });

        expect(result.pairs.map((p) => p.me.championKey)).toEqual(["1"]);
    });

    test("returns nothing when both players share a role", () => {
        const ds = makeDataset([{ key: "1", role: BOT, winrate: 0.5 }]);
        const result = getDuoSuggestions(ds, ds, new Map(), new Map(), config, {
            me: { role: BOT, pool: ["1"] },
            duo: { role: BOT, pool: ["1"] },
        });
        expect(result.pairs).toEqual([]);
    });

    test("reports how each pair fares against the enemy picks", () => {
        const ds = makeDataset([
            { key: "1", role: BOT, winrate: 0.5 },
            { key: "3", role: SUP, winrate: 0.5 },
            { key: "9", role: Role.Bottom, winrate: 0.5 },
            { key: "8", role: Role.Middle, winrate: 0.5 },
        ]);
        ds.championData["1"]!.statsByRole[BOT].matchup[Role.Middle]["8"] = {
            championKey: "8",
            games: 20000,
            wins: 20000 * 0.6,
        };
        ds.championData["8"]!.statsByRole[Role.Middle].matchup[BOT]["1"] = {
            championKey: "1",
            games: 20000,
            wins: 20000 * 0.4,
        };

        const enemy = new Map<Role, string>([[Role.Middle, "8"]]);
        const result = getDuoSuggestions(ds, ds, new Map(), enemy, config, {
            me: { role: BOT, pool: ["1"] },
            duo: { role: SUP, pool: ["3"] },
        });

        expect(result.pairs[0]!.matchupRating).toBeGreaterThan(0);
    });
});
