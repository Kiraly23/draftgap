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
                                    stats.matchup[role][other] = {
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
