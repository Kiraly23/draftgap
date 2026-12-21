import { describe, expect, it } from "bun:test";
import { Role } from "../models/Role";
import { Dataset } from "../models/dataset/Dataset";
import { ChampionData } from "../models/dataset/ChampionData";
import { defaultChampionRoleData } from "../models/dataset/ChampionRoleData";
import { AnalyzeDraftConfig, analyzeChampion } from "./analysis";
import { resolvePriorGames } from "./analysis";
import { suggestBans } from "./bans";

type Line = { role: Role; games: number; winrate: number };

/** Champions played in the roles given only, with no matchups unless set. */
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

/** Sets how `ally` does against `enemy`, both ways round. */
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

const mid = (games: number, winrate: number): Line[] => [
    { role: Role.Middle, games, winrate },
];

describe("suggestBans", () => {
    it("saves what the enemy would lose by picking something else", () => {
        const data = dataset({
            "1": mid(30000, 0.54),
            "2": mid(50000, 0.5),
            "3": mid(20000, 0.48),
        });
        const bans = suggestBans(data, data, new Map(), new Map(), config, {
            heldRoles: [Role.Middle],
        });
        expect(bans[0].championKey).toBe("1");

        // The enemy mid's expected strength, without and with the ban
        const priors = resolvePriorGames(config);
        const rating = (key: string) =>
            analyzeChampion(data, data, Role.Middle, key, priors.champion)
                .rating;
        const games = { "1": 30000, "2": 50000, "3": 20000 };
        const expected = (keys: (keyof typeof games)[]) => {
            const total = keys.reduce((s, k) => s + games[k], 0);
            return keys.reduce((s, k) => s + (games[k] / total) * rating(k), 0);
        };
        expect(bans[0].value).toBeCloseTo(
            expected(["1", "2", "3"]) - expected(["2", "3"]),
            6,
        );
        // Banning either of the others leaves more room to the strong one
        expect(bans[1].value).toBeLessThan(0);
        expect(bans[2].value).toBeLessThan(0);
    });

    it("leaves out what is gone and the roles the enemy has filled", () => {
        const data = dataset({
            "1": mid(30000, 0.54),
            "2": mid(50000, 0.5),
            "3": [{ role: Role.Top, games: 40000, winrate: 0.53 }],
            "4": [{ role: Role.Top, games: 40000, winrate: 0.5 }],
            "5": [{ role: Role.Top, games: 40000, winrate: 0.5 }],
        });
        const bans = suggestBans(
            data,
            data,
            new Map(),
            new Map([[Role.Top, "5"]]),
            config,
            { unavailable: ["1"] },
        );
        expect(bans.map((b) => b.championKey)).toEqual(["2"]);
    });

    it("weighs the enemy against your pool for the role you have left", () => {
        const data = dataset({
            "1": mid(40000, 0.5),
            "2": mid(40000, 0.5),
            "3": mid(40000, 0.5),
            "10": [{ role: Role.Bottom, games: 40000, winrate: 0.5 }],
        });
        matchup(data, [Role.Bottom, "10"], [Role.Middle, "1"], 20000, 0.44);

        const without = suggestBans(data, data, new Map(), new Map(), config);
        expect(without[0].value).toBeCloseTo(0, 6);

        const pool = [{ championKey: "10", role: Role.Bottom, weight: 1 }];
        const withPool = suggestBans(data, data, new Map(), new Map(), config, {
            pool,
        });
        expect(withPool[0].championKey).toBe("1");
        expect(withPool[0].value).toBeGreaterThan(0);
        expect(withPool[0].roles[0].worstFor?.championKey).toBe("10");
        // Your own champion is never one to ban
        expect(withPool.some((b) => b.championKey === "10")).toBe(false);

        // Locked in that role, the pool no longer counts but the pick does
        const locked = suggestBans(
            data,
            data,
            new Map([[Role.Bottom, "10"]]),
            new Map(),
            config,
            { pool: [{ championKey: "2", role: Role.Bottom, weight: 1 }] },
        );
        expect(locked[0].championKey).toBe("1");
        expect(locked[0].value).toBeCloseTo(withPool[0].value, 6);
    });
    it("counts no strength in a role a random teammate will fill", () => {
        // Bans all come first: a teammate is as likely as the enemy to end up
        // with the strong one there, so banning it saves nothing on average
        const data = dataset({
            "1": mid(30000, 0.56),
            "2": mid(50000, 0.5),
            "3": mid(20000, 0.48),
        });
        const open = suggestBans(data, data, new Map(), new Map(), config);
        for (const ban of open) expect(ban.value).toBeCloseTo(0, 9);

        // Held by a hover of yours, or by a pool, it counts again
        const held = suggestBans(data, data, new Map(), new Map(), config, {
            heldRoles: [Role.Middle],
        });
        const hovered = suggestBans(
            data,
            data,
            new Map([[Role.Middle, "2"]]),
            new Map(),
            config,
        );
        expect(held[0].championKey).toBe("1");
        expect(held[0].value).toBeGreaterThan(0);
        // With "2" taken by the hover, only "1" and "3" share the role
        expect(hovered[0].championKey).toBe("1");
        expect(hovered[0].value).toBeGreaterThan(0);
    });

    it("weighs the enemy against your duo partner's pool in their role", () => {
        const data = dataset({
            "1": [{ role: Role.Jungle, games: 40000, winrate: 0.53 }],
            "2": [{ role: Role.Jungle, games: 40000, winrate: 0.5 }],
            "3": [{ role: Role.Jungle, games: 40000, winrate: 0.5 }],
            "4": [{ role: Role.Jungle, games: 40000, winrate: 0.5 }],
            "10": [{ role: Role.Bottom, games: 40000, winrate: 0.5 }],
        });
        matchup(data, [Role.Jungle, "4"], [Role.Jungle, "2"], 20000, 0.42);
        const mine = [{ championKey: "10", role: Role.Bottom, weight: 1 }];
        const partner = [{ championKey: "4", role: Role.Jungle, weight: 1 }];

        // Alone, the jungle is a random teammate's: nothing there counts
        const alone = suggestBans(data, data, new Map(), new Map(), config, {
            pool: mine,
        });
        for (const ban of alone) expect(ban.value).toBeCloseTo(0, 9);

        // With the partner's pool, the strong one and their counter count
        const duo = suggestBans(data, data, new Map(), new Map(), config, {
            pool: [...mine, ...partner],
        });
        const keys = duo.map((b) => b.championKey);
        expect(keys.slice(0, 2).sort()).toEqual(["1", "2"]);
        expect(
            duo.find((b) => b.championKey === "2")!.roles[0].worstFor,
        ).toMatchObject({ championKey: "4", role: Role.Jungle });
        // The partner's champion is never one to ban
        expect(keys).not.toContain("4");
    });

    it("never turns a role with a single pick left into NaN", () => {
        // Everything else in the role is gone: banning the last one forces
        // nothing, as the enemy has no one else to play there
        const data = dataset({
            "1": mid(30000, 0.56),
            "2": mid(50000, 0.5),
        });
        const bans = suggestBans(data, data, new Map(), new Map(), config, {
            unavailable: ["2"],
        });
        for (const ban of bans) {
            expect(Number.isFinite(ban.value)).toBe(true);
            expect(Number.isFinite(ban.valueStdError)).toBe(true);
            expect(Number.isFinite(ban.winrateSaved)).toBe(true);
        }
    });

    it("proposes nothing when no champion has been played", () => {
        const data = dataset({ "1": mid(0, 0.5) });
        expect(suggestBans(data, data, new Map(), new Map(), config)).toEqual(
            [],
        );
    });
});
