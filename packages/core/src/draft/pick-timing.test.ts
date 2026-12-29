import { describe, expect, test } from "bun:test";
import { defaultChampionRoleData } from "../models/dataset/ChampionRoleData";
import type { Dataset } from "../models/dataset/Dataset";
import { ROLES, type Role } from "../models/Role";
import { ratingToWinrate } from "../rating/ratings";
import type { AnalyzeDraftConfig } from "./analysis";
import { matchupShift } from "./fallbacks";
import { laneReveals, pickTiming } from "./pick-timing";
import type { Suggestion } from "./suggestions";
import type { WeightedTeamComp } from "./team-comp";

const config: AnalyzeDraftConfig = {
    ignoreChampionWinrates: false,
    riskLevel: "medium",
    minGames: 0,
};

function fixture(counter = true, demand = 10_000) {
    const played: Record<string, number> = {
        plan: demand,
        backup: 10000,
        threat: 80000,
        neutral: 10000,
    };
    const stats = (key: string) => {
        const games = played[key];
        const data = { ...defaultChampionRoleData(), games, wins: games / 2 };
        for (const other of Object.keys(played)) {
            if (other === key) continue;
            for (const enemy of ROLES) {
                // Neutral lane pairing, so the role shares follow popularity.
                const together = (games * played[other]) / (demand + 100_000);
                data.synergy[enemy][other] = {
                    championKey: other,
                    games: together,
                    wins: together / 2,
                };
                const edge = (a: string, b: string) =>
                    b === "threat" && counter && enemy !== 4
                        ? a === "plan"
                            ? -0.15
                            : a === "backup"
                              ? 0.15
                              : 0
                        : 0;
                data.matchup[enemy][other] = {
                    championKey: other,
                    games: 50_000,
                    wins: 50_000 * (0.5 + edge(key, other) - edge(other, key)),
                };
            }
        }
        return data;
    };
    return {
        version: "test",
        date: "",
        championData: Object.fromEntries(
            Object.keys(played).map((key) => [
                key,
                {
                    key,
                    id: key,
                    name: key,
                    i18n: {},
                    statsByRole: Object.fromEntries(
                        ROLES.map((role) => [role, stats(key)]),
                    ),
                },
            ]),
        ),
    } as unknown as Dataset;
}

const team = (...entries: [Role, string][]): WeightedTeamComp[] => [
    { comp: new Map(entries), probability: 1 },
];
function input(gap = 4, role: Role = 0): Parameters<typeof pickTiming>[4] {
    const rows = ["plan", "backup"].map((championKey, i) => {
        const rating = -gap * i;
        return {
            championKey,
            role,
            draftResult: {
                totalRating: rating,
                ratingStdError: 1,
                winrate: ratingToWinrate(rating),
            },
            effects: [{ scenario: 0, weight: 1, rating, variance: 1 }],
        } as unknown as Suggestion;
    });
    return {
        rows,
        theory: rows,
        mode: "optimal",
        known: false,
        rules: {
            bans: new Set(),
            playerRole: role,
            favourite: () => false,
            objective: "solid",
        },
    };
}

describe("ordre du pick personnel", () => {
    test("attendre permet de changer de champion contre une réponse fréquente", () => {
        const before = input();
        const saved = structuredClone(before.rows);
        const plan = pickTiming(fixture(), team(), team(), config, before);
        expect(plan?.action).toBe("wait");
        expect(plan?.example).toEqual({
            opponent: "threat",
            instead: "backup",
        });
        expect(before.rows).toEqual(saved);
        expect(plan?.take).toBeCloseTo(1 / 11);
        before.rules.bans = new Set(["threat"]);
        expect(
            pickTiming(fixture(), team(), team(), config, before)?.action,
        ).toBe("even");
    });

    test("le premier choix populaire coûte cher à perdre, sauf si le remplaçant est équivalent", () => {
        const data = fixture(false, 250000);
        const plan = pickTiming(data, team(), team(), config, input(60));
        expect(plan?.action).toBe("early");
        expect(plan?.replacement).toBe("backup");
        expect(pickTiming(data, team(), team(), config, input(0))?.action).toBe(
            "even",
        );
    });

    test("pas de remplaçant fictif dans le pool, l’inventaire ou les lignes filtrées", () => {
        const data = fixture();
        const run = (options: ReturnType<typeof input>) =>
            pickTiming(data, team(), team(), config, options);
        const options = input();
        const pool = { champions: ["plan"], priority: [] };
        expect(run({ ...options, mode: "pool", pool })?.action).toBe("only");
        options.rules.owned = new Set(["plan"]);
        expect(run({ ...options, mode: "personal", known: true })?.action).toBe(
            "only",
        );
        options.rules.bans = new Set(["plan"]);
        expect(run(options)).toBeUndefined();
        const one = options.rows.slice(0, 1);
        expect(run({ ...input(), rows: one, theory: one })?.action).toBe(
            "only",
        );
        expect(run({ ...input(), rows: [], theory: [] })).toBeUndefined();
    });

    test("ne conseille pas un échange impossible ou un rôle déjà révélé", () => {
        const data = fixture();
        const picked = team([0, "neutral"]);
        expect(
            pickTiming(data, picked, team(), config, input()),
        ).toBeUndefined();
        expect(
            pickTiming(data, team(), picked, config, input()),
        ).toBeUndefined();
        const last = team([1, "a"], [2, "b"], [3, "c"], [4, "d"]);
        expect(pickTiming(data, last, team(), config, input())).toBeUndefined();
        expect(pickTiming(data, team(), [], config, input())).toBeUndefined();
    });

    test("en botlane le support adverse reste informatif après le pick ADC", () => {
        const data = fixture();
        const plan = pickTiming(
            data,
            team(),
            team([3, "neutral"]),
            config,
            input(4, 3),
        );
        expect(plan?.take).toBeCloseTo(0.1);
        expect(
            pickTiming(
                data,
                team(),
                team([3, "neutral"], [4, "threat"]),
                config,
                input(4, 3),
            ),
        ).toBeUndefined();
    });

    test("une voie probablement déjà remplie ne justifie pas à elle seule d’attendre", () => {
        const data = fixture();
        const open = team([1, "neutral"])[0];
        const closed = team([0, "neutral"])[0];
        const full = pickTiming(data, team(), [open], config, input())!;
        const partial = pickTiming(
            data,
            team(),
            [
                { ...open, probability: 0.01 },
                { ...closed, probability: 0.99 },
            ],
            config,
            input(),
        )!;
        expect(full.action).toBe("wait");
        expect(partial.action).toBe("even");
        expect(partial.points).toBeCloseTo(0.01 * full.points!, 6);
        expect(partial.take).toBeCloseTo(0.01 * full.take, 6);
    });

    test("un seul champion flex, deux rôles pondérés et une incertitude sur le rôle", () => {
        const reveals = laneReveals([
            {
                role: 3,
                open: 1,
                replies: [
                    { championKey: "threat", probability: 0.5 },
                    { championKey: "other", probability: 0.5 },
                ],
            },
            {
                role: 4,
                open: 0.25,
                replies: [{ championKey: "threat", probability: 1 }],
            },
        ]);
        expect(reveals).toHaveLength(2);
        expect(reveals[0].probability).toBeCloseTo(0.6);
        expect(reveals[0].roles[0].probability).toBeCloseTo(2 / 3);
        expect(reveals[1].probability).toBeCloseTo(0.4);
        const row = input(4, 3).rows[0];
        const shift = matchupShift(fixture(), config);
        const mixed = shift(row, reveals[0]);
        const adc = shift(row, { role: 3, championKey: "threat" });
        const support = shift(row, { role: 4, championKey: "threat" });
        expect(mixed.rating).toBeCloseTo((2 * adc.rating + support.rating) / 3);
        expect(mixed.variance).toBeGreaterThan(
            (2 * adc.variance + support.variance) / 3,
        );
    });
});
