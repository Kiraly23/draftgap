import { describe, expect, test } from "bun:test";
import type { Dataset } from "../models/dataset/Dataset";
import { Role, ROLES } from "../models/Role";
import { ratingToWinrate } from "../rating/ratings";
import { choiceRow, rankedChoices } from "./choices";
import { expressPlan, type ExpressCard } from "./express";
import { recommend, recommendFromPool, type PickRules } from "./recommendation";
import type { ExposureLevel } from "./robustness";
import type { Suggestion } from "./suggestions";

const bot = Role.Bottom;
const rules: PickRules = {
    playerRole: bot,
    bans: new Set(),
    favourite: () => false,
    objective: "solid",
    mastery: () => 0,
};

function pick(championKey: string, rating = 0, error = 2): Suggestion {
    return {
        championKey,
        role: bot,
        effects: [
            {
                scenario: 0,
                weight: 1,
                rating,
                variance: error ** 2,
                terms: { champion: rating, duo: 0, matchup: 0 },
            },
        ],
        draftResult: {
            totalRating: rating,
            ratingStdError: error,
            winrate: ratingToWinrate(rating),
            allyDuoRating: { duoResults: [] },
        },
    } as unknown as Suggestion;
}

type Lane = NonNullable<ExpressCard["lane"]>;
function blind(level: ExposureLevel, points: number, coverage = 1): Lane {
    return {
        level,
        answers: [],
        exposure: {
            from: [bot, 4],
            expected: 0,
            adverse: -points,
            points,
            coverage,
            feared: points
                ? [
                      {
                          championKey: "enemy",
                          role: bot,
                          rating: -points,
                          probability: 0.1,
                      },
                  ]
                : [],
        },
    };
}

function lane(rating: number, support = 0, clear = true): Lane {
    return {
        answers: [
            { role: bot, championKey: "enemy", rating, clear },
            { role: 4, championKey: "second", rating: support, clear: true },
        ],
    };
}

const team = (...entries: [Role, string][]) => [
    { comp: new Map(entries), probability: 1 },
];
function plan(
    rows: Suggestion[],
    reads: Record<string, Lane> = {},
    options: Partial<Parameters<typeof expressPlan>[0]> = {},
) {
    const advice = recommend(rows, rules);
    return expressPlan({
        choices: rankedChoices(advice.legal, advice.pick),
        tied: advice.tied,
        allies: [],
        duos: true,
        read: (s) => reads[s.championKey],
        ...options,
    });
}
const keys = (result: ReturnType<typeof expressPlan>) =>
    result.cards.map((c) => c.suggestion.championKey);

describe("Express", () => {
    test("ne remplit pas des cartes sans motif et distingue absence d’option et avance", () => {
        expect(plan([]).cards).toEqual([]);
        const first = pick("a");
        expect(plan([first]).verdict).toBe("only");
        const close = plan([first, pick("b", -1), pick("c", -2)]);
        expect(close.verdict).toBe("close");
        expect(keys(close)).toEqual(["a"]);
        expect(plan([first, pick("b", -15)]).verdict).toBe("clear");
        expect(
            plan([first, { ...pick("b", -1), effects: undefined }]).verdict,
        ).toBe("unknown");
    });

    test("conserve le favori et trouve le meilleur blind au-delà du troisième, sans modifier les scores", () => {
        const rows = [pick("a", 2), pick("b", 1), pick("c"), pick("d", -1)];
        const saved = JSON.stringify(rows);
        const advice = recommend(rows, {
            ...rules,
            favourite: (k) => k === "b",
        });
        const result = plan(
            rows,
            {
                b: blind("high", 14),
                a: blind("high", 13),
                c: blind("medium", 8),
                d: blind("low", 0),
            },
            {
                choices: rankedChoices(advice.legal, advice.pick),
                tied: advice.tied,
            },
        );
        expect(keys(result)).toEqual(["b", "d"]);
        expect(result.cards[1].safety?.kind).toBe("blind");
        expect(result.cards[0].suggestion).toBe(rows[1]);
        expect(JSON.stringify(rows)).toBe(saved);
    });

    test("écarte rareté, données manquantes, simples changements de catégorie et pertes trop grandes", () => {
        const first = pick("a"),
            other = pick("b", -1);
        for (const b of [
            blind("low", 0, 0.5),
            blind("high", 2),
            blind("medium", 9),
            { ...blind("low", 0), level: undefined },
        ]) {
            expect(
                keys(plan([first, other], { a: blind("high", 10), b })),
            ).toEqual(["a"]);
        }
        const reads = { a: blind("high", 30), b: blind("low", 0) };
        expect(keys(plan([first, pick("b", -12, 20)], reads))).toEqual(["a"]);
        expect(keys(plan([first, pick("b", -7)], reads))).toEqual(["a"]);
        expect(
            keys(plan([first, other], reads, { tied: new Set(["a:3"]) })),
        ).toEqual(["a"]);
        other.effects![0].weight = 0.9;
        expect(plan([first, other], reads).verdict).toBe("unknown");
    });

    test("demande un renversement clair contre le même adversaire et un bénéfice sur toute la botlane", () => {
        const rows = ["a", "b", "c", "d"].map((k) => pick(k));
        const reads = {
            a: lane(-6),
            b: lane(8, 0, false),
            c: lane(8, -20),
            d: lane(2),
        };
        const result = plan(rows, reads);
        expect(keys(result)).toEqual(["a", "d"]);
        expect(result.cards[1].safety).toEqual({
            kind: "counter",
            enemy: "enemy",
        });
        reads.d.answers[0].championKey = "other";
        expect(keys(plan(rows, reads))).toEqual(["a"]);
    });

    test("respecte les bans, la possession, le pool et son repli", () => {
        const rows = ["a", "b", "c", "d", "e"].map((k) => pick(k));
        const reads = {
            a: lane(-5),
            b: lane(20),
            c: lane(15),
            d: lane(6),
            e: lane(3),
        };
        const limited = {
            ...rules,
            bans: new Set(["b"]),
            owned: new Set(["a", "b", "d", "e"]),
        };
        for (const outside of [true, false]) {
            const advice = recommendFromPool(
                rows,
                limited,
                new Set(outside ? ["b", "c"] : ["a", "b", "c", "e"]),
            );
            expect(advice.outside).toBe(outside);
            expect(
                keys(
                    plan(rows, reads, {
                        choices: rankedChoices(advice.legal, advice.pick),
                        tied: advice.tied,
                    }),
                ),
            ).toEqual(["a", outside ? "d" : "e"]);
        }
    });

    test("résout un conseil Optimal recalculé séparément, refuse un clic périmé ou un autre rôle", () => {
        const card = pick("a"),
            row = pick("a");
        const wrongRole = { ...row, role: Role.Middle };
        expect(choiceRow(card, [card], [wrongRole, row])).toBe(row);
        expect(choiceRow(card, [card], [wrongRole])).toBeUndefined();
        expect(choiceRow(card, [row], [row])).toBeUndefined();
        expect(choiceRow(card, [card], [])).toBeUndefined();
    });
});

function lineup(physical = 0.8) {
    const teamKeys = ["top", "mid", "sup", "a", "b", "c"];
    const dataset = {
        championData: Object.fromEntries(
            teamKeys.map((key) => [
                key,
                {
                    attributes: { tags: ["Marksman"], attackRange: 550 },
                    statsByRole: Object.fromEntries(
                        ROLES.map((r) => [
                            r,
                            {
                                games: 1000,
                                damageProfile: {
                                    physical,
                                    magic: 1 - physical,
                                    true: 0,
                                },
                            },
                        ]),
                    ),
                },
            ]),
        ),
    } as unknown as Dataset;
    return { allies: team([0, "top"], [2, "mid"], [4, "sup"]), dataset };
}

describe("l’apport à la composition", () => {
    test("un dernier choix à distance évite cinq corps à corps", () => {
        const options = lineup(0.5);
        const champions = options.dataset.championData;
        options.allies[0].comp.set(Role.Jungle, "c");
        for (const champion of Object.values(champions))
            champion.attributes = { tags: ["Fighter"], attackRange: 150 };
        champions.b.attributes = { tags: ["Marksman"], attackRange: 550 };
        const result = plan([pick("a"), pick("b")], {}, options);
        expect(result.cards[1].team?.kind).toBe("range");
    });
    test("distingue la compo du contre, fusionne deux bénéfices sur une seule carte", () => {
        const options = lineup();
        const original = [...options.allies[0].comp];
        const rows = [pick("a"), pick("b"), pick("c")];
        options.dataset.championData.c.statsByRole[bot].damageProfile = {
            physical: 0.1,
            magic: 0.9,
            true: 0,
        };
        const result = plan(
            rows,
            { a: lane(-5), b: lane(6), c: lane(4) },
            options,
        );
        expect(keys(result)).toEqual(["a", "b", "c"]);
        expect(result.cards[2].team?.kind).toBe("balance");
        expect(result.cards[2].safety).toBeUndefined();
        const joint = plan(
            rows,
            { a: lane(-5), b: lane(4), c: lane(6) },
            options,
        );
        expect(keys(joint)).toEqual(["a", "c"]);
        expect(joint.cards[1].team?.kind).toBe("balance");
        expect(joint.cards[1].safety?.kind).toBe("counter");
        expect([...options.allies[0].comp]).toEqual(original);
    });

    test("ignore les profils incomplets et les franchissements minuscules du seuil de dégâts", () => {
        const options = lineup(0.73);
        const rows = [pick("a"), pick("b")];
        const stats = options.dataset.championData.b.statsByRole[bot];
        stats.damageProfile = { physical: 0.65, magic: 0.35, true: 0 };
        expect(keys(plan(rows, {}, options))).toEqual(["a"]);
        stats.damageProfile = { physical: 0, magic: 0, true: 0 };
        expect(keys(plan(rows, {}, options))).toEqual(["a"]);
        stats.damageProfile = { physical: 0, magic: 1, true: 0 };
        options.dataset.championData.mid.statsByRole[2].games = 0;
        expect(keys(plan(rows, {}, options))).toEqual(["a"]);
    });

    test("ne résout pas la première ligne avec une classe inconnue ou une nouvelle alerte", () => {
        const options = lineup(0.68);
        const rows = [pick("a"), pick("b")];
        const b = options.dataset.championData.b;
        b.attributes = undefined;
        expect(keys(plan(rows, {}, options))).toEqual(["a"]);
        b.attributes = { tags: ["Tank"], attackRange: 150 };
        expect(plan(rows, {}, options).cards[1].team?.kind).toBe("frontline");
        b.statsByRole[bot].damageProfile = { physical: 1, magic: 0, true: 0 };
        expect(keys(plan(rows, {}, options))).toEqual(["a"]);
    });

    test("exige un duo mieux étayé avec le même allié dans un rôle probable", () => {
        const [a, b] = [pick("a"), pick("b")];
        const allies = team([4, "sup"]);
        for (const s of [a, b])
            s.draftResult.allyDuoRating.duoResults.push({
                championKeyA: "sup",
                roleA: 4,
                championKeyB: s.championKey,
                roleB: 3,
                games: 2000,
                wins: 1000,
                rating: s === a ? 3 : 5,
                ratingStdError: 1,
            });
        expect(keys(plan([a, b], {}, { allies }))).toEqual(["a"]);
        b.draftResult.allyDuoRating.duoResults[0].rating = 8;
        expect(plan([a, b], {}, { allies }).cards[1].team).toEqual({
            kind: "duo",
            partner: "sup",
        });
        expect(keys(plan([a, b], {}, { allies, duos: false }))).toEqual(["a"]);
        allies[0].probability = 0.6;
        expect(keys(plan([a, b], {}, { allies }))).toEqual(["a"]);
    });
});
