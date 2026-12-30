import { describe, expect, test } from "bun:test";
import { defaultChampionRoleData } from "../models/dataset/ChampionRoleData";
import type { Dataset } from "../models/dataset/Dataset";
import { ROLES, type Role } from "../models/Role";
import type { AnalyzeDraftConfig } from "./analysis";
import { exposureScale, laneAnswers, pickExposure } from "./robustness";

const config: AnalyzeDraftConfig = {
    ignoreChampionWinrates: false,
    riskLevel: "medium",
    minGames: 0,
};
const GAMES = 20_000;
/** Winrates of the row's champion against the column's, 50 % when absent. */
function world(
    winrates: Record<string, Record<string, number>>,
    games: Record<string, number> = {},
): Dataset {
    const keys = ["safe", "risky", "x", "y", "z", "rare"];
    const winrate = (a: string, b: string) =>
        winrates[a]?.[b] ?? 1 - (winrates[b]?.[a] ?? 0.5);
    return {
        version: "test",
        date: "",
        championData: Object.fromEntries(
            keys.map((key) => [
                key,
                {
                    key,
                    id: key,
                    name: key,
                    i18n: {},
                    statsByRole: Object.fromEntries(
                        ROLES.map((role) => {
                            const stats = {
                                ...defaultChampionRoleData(),
                                games: games[key] ?? GAMES,
                                wins: (games[key] ?? GAMES) / 2,
                            };
                            for (const other of keys)
                                if (other !== key)
                                    for (const enemy of ROLES)
                                        stats.matchup[enemy][other] = {
                                            championKey: other,
                                            games: 50_000,
                                            wins: 50_000 * winrate(key, other),
                                        };
                            return [role, stats];
                        }),
                    ),
                },
            ]),
        ),
    } as unknown as Dataset;
}
const TOP: Role = 0;
const against = (...picks: [Role, string][]) => [
    { comp: new Map(picks), probability: 1 },
];
const uneven = world({ risky: { x: 0.4, y: 0.6, z: 0.5 } });

describe("exposition d'un pick", () => {
    test("un champion contré est plus exposé qu'un champion régulier", () => {
        const safe = pickExposure(uneven, "safe", TOP, [], [], config)!;
        const risky = pickExposure(uneven, "risky", TOP, [], [], config)!;
        expect(risky.points).toBeGreaterThan(safe.points);
        expect(risky.adverse).toBeLessThan(risky.expected);
        expect(risky.feared.map((f) => f.championKey)).toEqual(["x"]);
    });
    test("un contre banni ou déjà pris ailleurs n'est plus à craindre", () => {
        const banned = pickExposure(uneven, "risky", TOP, [], [], config, ["x"])!;
        expect(banned.feared).toEqual([]);
        const taken = pickExposure(
            uneven, "risky", TOP, against([1, "x"]), [], config,
        )!;
        expect(taken.feared).toEqual([]);
        expect(banned.points).toBeLessThan(
            pickExposure(uneven, "risky", TOP, [], [], config)!.points,
        );
    });
    test("plus rien n'est à craindre une fois l'adversaire direct connu", () => {
        const known = pickExposure(
            uneven, "risky", TOP, [], against([TOP, "y"]), config,
        )!;
        expect(known.from).toEqual([]);
        expect(known.points).toBe(0);
    });
    test("un rôle adverse incertain compte pour sa probabilité", () => {
        const half = pickExposure(uneven, "risky", TOP, [], [
            { comp: new Map([[TOP, "z"]]), probability: 0.5 },
            { comp: new Map([[2 as Role, "z"]]), probability: 0.5 },
        ], config)!;
        const full = pickExposure(
            uneven, "risky", TOP, [], against([2, "z"]), config,
        )!;
        expect(half.points).toBeCloseTo(full.points / 2);
    });
    test("un rôle à peine ouvert pèse peu dans les contres à craindre", () => {
        // Jungle presque sûrement prise : ses contres passent après ceux du mid.
        const [MID, SUPPORT, ADC] = [2, 4, 3] as Role[];
        const data = world({ risky: { x: 0.4, y: 0.45 } });
        const only = (key: string, roles: Role[]) => {
            for (const role of ROLES)
                if (!roles.includes(role))
                    data.championData[key].statsByRole[role].games = 0;
        };
        only("x", [SUPPORT]);
        only("y", [ADC]);
        const comps = [
            { comp: new Map([[SUPPORT, "z"]]), probability: 0.9 },
            { comp: new Map([[MID, "z"]]), probability: 0.1 },
        ];
        const { feared } = pickExposure(data, "risky", ADC, [], comps, config)!;
        const sure = pickExposure(data, "risky", ADC, [], [], config)!;
        const chance = (list: typeof feared) =>
            list.find((f) => f.championKey === "x")!.probability;
        expect(sure.feared[0].championKey).toBe("x");
        expect(feared[0].championKey).toBe("y");
        const alone = pickExposure(
            data, "risky", ADC, [], [{ ...comps[1], probability: 1 }], config,
        )!;
        expect(chance(feared)).toBeCloseTo(0.1 * chance(alone.feared));
    });
    test("un champion jouable ADC et support n'est nommé qu'une fois", () => {
        const data = world({ risky: { x: 0.4 } });
        const { feared } = pickExposure(data, "risky", 3, [], [], config)!;
        expect(feared.map((f) => f.championKey)).toEqual(["x"]);
        // Ses deux chances s'ajoutent.
        const [adc] = pickExposure(
            data, "risky", 3, [], against([4, "z"]), config,
        )!.feared;
        expect(feared[0].probability).toBeGreaterThan(1.3 * adc.probability);
        expect(feared[0].probability).toBeLessThanOrEqual(1);
    });
    test("chaque ban retire un contre et laisse passer le suivant", () => {
        const data = world({ risky: { x: 0.4, y: 0.42, z: 0.44, rare: 0.46 } });
        const names = (...bans: string[]) =>
            pickExposure(data, "risky", TOP, [], [], config, bans)!.feared.map(
                (f) => f.championKey,
            );
        expect(names()).toEqual(["x", "y", "z"]);
        expect(names("x")).toEqual(["y", "z", "rare"]);
        expect(names("x", "y")).toEqual(["z", "rare"]);
    });
    test("bannir ses contres fait baisser le mot d'exposition", () => {
        const data = world({ risky: { x: 0.4 } });
        const say = exposureScale(data, config);
        const now = (bans: string[]) =>
            say(
                "risky",
                TOP,
                pickExposure(data, "risky", TOP, [], [], config, bans),
            );
        expect(now([])).toBe("high");
        expect(now(["x"])).not.toBe("high");
    });
    test("un contre très rare passe après un contre moins dur mais courant", () => {
        const data = world(
            { risky: { rare: 0.35, x: 0.46 } },
            { rare: 200 },
        );
        const { feared } = pickExposure(data, "risky", TOP, [], [], config)!;
        expect(feared.map((f) => f.championKey)).toEqual(["x", "rare"]);
    });
    test("un contre vu sur trop peu de parties n'est pas nommé", () => {
        const data = world({ risky: { x: 0.4 } });
        for (const [a, b] of [["risky", "x"], ["x", "risky"]]) {
            const cell = data.championData[a].statsByRole[TOP].matchup[TOP][b];
            cell.wins *= 20 / cell.games;
            cell.games = 20;
        }
        expect(
            pickExposure(data, "risky", TOP, [], [], config)!.feared,
        ).toEqual([]);
    });
    test("aucun mot pour un champion trop peu joué", () => {
        const say = exposureScale(
            world({ risky: { x: 0.4, y: 0.6 } }, { rare: 100 }),
            config,
        );
        expect(say("rare", TOP)).toBeUndefined();
        expect(say("risky", TOP)).toBe("high");
    });
    test("des matchups absents côté support ne rendent pas un ADC sûr", () => {
        const data = world({});
        const bot = data.championData.safe.statsByRole[3];
        for (const key of ["x", "y"]) {
            delete bot.matchup[4][key];
            delete data.championData[key].statsByRole[4].matchup[3].safe;
        }
        const exposure = pickExposure(data, "safe", 3, [], [], config)!;
        expect(exposure.coverage).toBeCloseTo(0.6);
        expect(exposureScale(data, config)("safe", 3, exposure)).toBeUndefined();
    });
    test("neutraliser les matchups retire le conseil de blind et les menaces", () => {
        const off = { ...config, weights: { matchup: 0 } };
        expect(exposureScale(uneven, off)("risky", TOP)).toBeUndefined();
        expect(pickExposure(uneven, "risky", TOP, [], [], off)?.feared).toEqual([]);
    });
    test("l'adversaire connu dit si le pick y répond", () => {
        const [good] = laneAnswers(
            uneven, "risky", TOP, new Map([[TOP, "y"]]), config,
        );
        expect(good.rating).toBeGreaterThan(0);
        expect(good.clear).toBe(true);
        const [even] = laneAnswers(
            uneven, "risky", TOP, new Map([[TOP, "z"]]), config,
        );
        expect(even.clear).toBe(false);
        expect(
            laneAnswers(uneven, "risky", TOP, new Map([[2, "y"]]), config),
        ).toEqual([]);
    });
    test("un champion inconnu du patch ne fait rien planter", () => {
        expect(pickExposure(uneven, "?", TOP, [], [], config)).toBeUndefined();
        expect(laneAnswers(uneven, "?", TOP, new Map(), config)).toEqual([]);
    });
});
