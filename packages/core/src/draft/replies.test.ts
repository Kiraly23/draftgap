import { describe, expect, test } from "bun:test";
import { defaultChampionRoleData } from "../models/dataset/ChampionRoleData";
import type { Dataset } from "../models/dataset/Dataset";
import { ROLES, type Role } from "../models/Role";
import { type AnalyzeDraftConfig, analyzeDraft } from "./analysis";
import {
    adverseMean,
    enemyReplies,
    replyChange,
    replyOutlook,
    roleReplies,
} from "./replies";

const config: AnalyzeDraftConfig = {
    ignoreChampionWinrates: false,
    riskLevel: "medium",
    minGames: 0,
};
let seed = 7;
const random = () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
};
const KEYS = Array.from({ length: 14 }, (_, i) => `c${i}`);

/** Every champion plays every role, with uneven matchups and duos. */
function world(): Dataset {
    seed = 7;
    const data = {
        version: "test",
        date: "",
        championData: Object.fromEntries(
            KEYS.map((key) => [
                key,
                {
                    key,
                    id: key,
                    name: key,
                    i18n: {},
                    statsByRole: Object.fromEntries(
                        ROLES.map((role) => {
                            const games = 5_000 + random() * 50_000;
                            return [
                                role,
                                {
                                    ...defaultChampionRoleData(),
                                    games,
                                    wins: games * (0.47 + random() * 0.06),
                                },
                            ];
                        }),
                    ),
                },
            ]),
        ),
    } as unknown as Dataset;
    for (const a of KEYS)
        for (const b of KEYS)
            for (const r of ROLES)
                for (const o of ROLES) {
                    if (a === b) continue;
                    const games = 200 + random() * 3_000;
                    const cell = () => ({
                        championKey: b,
                        games,
                        wins: games * (0.42 + random() * 0.16),
                    });
                    const stats = data.championData[a].statsByRole[r];
                    stats.matchup[o][b] = cell();
                    if (r !== o) stats.synergy[o][b] = cell();
                }
    return data;
}
const data = world();
const comp = (picks: Partial<Record<Role, string>>) =>
    new Map(
        Object.entries(picks).map(([r, k]) => [Number(r) as Role, k as string]),
    );
const sure = (picks: Partial<Record<Role, string>>) => [
    { comp: comp(picks), probability: 1 },
];
const sum = (values: { probability: number }[]) =>
    values.reduce((s, v) => s + v.probability, 0);

describe("enemy replies", () => {
    test("share out what is available, and nothing else", () => {
        const all = enemyReplies(
            data,
            sure({ 3: "c0", 1: "c1" }),
            sure({ 4: "c2" }),
            config,
            ["c3", "c4"],
        );
        expect(all.map((r) => r.role)).toEqual([0, 1, 2, 3]);
        for (const { open, replies } of all) {
            expect(open).toBe(1);
            expect(sum(replies)).toBeCloseTo(1, 12);
            const keys = replies.map((r) => r.championKey);
            expect(keys).toHaveLength(9);
            for (const gone of ["c0", "c1", "c2", "c3", "c4"])
                expect(keys).not.toContain(gone);
        }
    });

    test("are popularity alone without a lean nor a partner", () => {
        const replies = roleReplies(
            data,
            3,
            comp({ 3: "c0" }),
            comp({}),
            new Set(["c0"]),
            config,
            { counter: 0 },
        );
        const games = (k: string) =>
            data.championData[k].statsByRole[3].games;
        const [a, b] = replies;
        expect(a.probability / b.probability).toBeCloseTo(
            games(a.championKey) / games(b.championKey),
            10,
        );
    });

    test("lean towards what beats the opponent in the lane only", () => {
        const at = (ally: Partial<Record<Role, string>>, counter: number) =>
            new Map(
                roleReplies(
                    data,
                    3,
                    comp(ally),
                    comp({}),
                    new Set(["c0"]),
                    config,
                    { counter },
                ).map((r) => [r.championKey, r.probability]),
            );
        // Against another role nothing moves
        expect([...at({ 0: "c0" }, 1)]).toEqual([...at({ 0: "c0" }, 0)]);
        const change = (k: string) =>
            replyChange(
                data,
                data,
                comp({ 3: "c0" }),
                comp({}),
                3,
                k,
                { ...config, ignoreChampionWinrates: true },
            );
        const ordered = KEYS.slice(1).sort((a, b) => change(a) - change(b));
        const flat = at({ 3: "c0" }, 0);
        const lean = at({ 3: "c0" }, 1);
        const ratio = (k: string) => lean.get(k)! / flat.get(k)!;
        expect(ratio(ordered[0])).toBeGreaterThan(1);
        expect(ratio(ordered.at(-1)!)).toBeLessThan(1);
    });

    test("follow the marksman or support already there", () => {
        const paired = structuredClone(data);
        paired.championData.c5.statsByRole[3].synergy[4].c2.games = 40_000;
        const at = (enemy: Partial<Record<Role, string>>) =>
            roleReplies(
                paired,
                3,
                comp({}),
                comp(enemy),
                new Set(["c2"]),
                config,
            ).find((r) => r.championKey === "c5")!.probability;
        expect(at({ 4: "c2" })).toBeGreaterThan(2 * at({}));
        expect(at({ 1: "c2" })).toBe(at({}));
    });

    test("weigh the possible roles of a flex pick", () => {
        const comps = [
            { comp: comp({ 3: "c2" }), probability: 0.7 },
            { comp: comp({ 4: "c2" }), probability: 0.3 },
        ];
        const all = enemyReplies(data, sure({}), comps, config);
        const open = Object.fromEntries(all.map((r) => [r.role, r.open]));
        expect(open[3]).toBeCloseTo(0.3, 12);
        expect(open[4]).toBeCloseTo(0.7, 12);
        expect(open[0]).toBeCloseTo(1, 12);
        for (const r of all) expect(sum(r.replies)).toBeCloseTo(1, 12);
        // The marksman still to come would play with c2 as a support
        const alone = roleReplies(
            data,
            3,
            comp({}),
            comp({ 4: "c2" }),
            new Set(["c2"]),
            config,
        );
        expect(all.find((r) => r.role === 3)!.replies[0].probability).toBeCloseTo(
            alone[0].probability,
            12,
        );
    });

    test("stop once the team is full or everything is gone", () => {
        const full = sure({ 0: "c0", 1: "c1", 2: "c2", 3: "c3", 4: "c4" });
        expect(enemyReplies(data, sure({}), full, config)).toEqual([]);
        expect(enemyReplies(data, sure({}), sure({}), config, KEYS)).toEqual([]);
    });
});

describe("what a reply changes", () => {
    test("is a full analysis with it minus one without", () => {
        const variants: AnalyzeDraftConfig[] = [
            config,
            { ...config, ignoreChampionWinrates: true },
            {
                ...config,
                riskLevel: "high" as AnalyzeDraftConfig["riskLevel"],
                weights: { champion: 0.8, duo: 0.5, matchup: 1.3 },
            },
        ];
        for (const c of variants)
            for (const [ally, enemy] of [
                [{}, {}],
                [{ 3: "c0" }, { 4: "c1" }],
                [
                    { 0: "c0", 1: "c1", 2: "c2", 3: "c3", 4: "c4" },
                    { 0: "c5", 4: "c6", 1: "c7" },
                ],
            ] as Partial<Record<Role, string>>[][])
                for (const role of ROLES.filter((r) => !enemy[r]))
                    for (const key of ["c9", "c12"]) {
                        const rating = (e: Partial<Record<Role, string>>) =>
                            analyzeDraft(data, data, comp(ally), comp(e), c)
                                .totalRating;
                        expect(
                            replyChange(
                                data,
                                data,
                                comp(ally),
                                comp(enemy),
                                role,
                                key,
                                c,
                            ),
                        ).toBeCloseTo(
                            rating({ ...enemy, [role]: key }) - rating(enemy),
                            9,
                        );
                    }
    });

    test("averages the replies, over the uncertain roles too", () => {
        const ally = sure({ 3: "c0" });
        const enemies = [
            { comp: comp({ 1: "c2" }), probability: 0.6 },
            { comp: comp({ 2: "c2" }), probability: 0.4 },
        ];
        const rating = (e: Map<Role, string>) =>
            analyzeDraft(data, data, ally[0].comp, e, config).totalRating;
        const taken = new Set(["c0", "c2"]);
        const outlook = replyOutlook(data, data, ally, enemies, config);
        for (const { role, expected, adverse, replies } of outlook) {
            let sumOf = 0;
            let mass = 0;
            for (const e of enemies) {
                if (e.comp.has(role)) continue;
                mass += e.probability;
                for (const r of roleReplies(
                    data,
                    role,
                    ally[0].comp,
                    e.comp,
                    taken,
                    config,
                ))
                    sumOf +=
                        e.probability *
                        r.probability *
                        (rating(new Map(e.comp).set(role, r.championKey)) -
                            rating(e.comp));
            }
            expect(expected).toBeCloseTo(sumOf / mass, 9);
            expect(adverse).toBeLessThan(expected);
            expect(sum(replies)).toBeCloseTo(1, 12);
        }
    });
});

test("the adverse case averages the worst share", () => {
    const outcomes = [
        { value: 10, probability: 0.5 },
        { value: -10, probability: 0.1 },
        { value: 0, probability: 0.4 },
    ];
    expect(adverseMean(outcomes, 0.2)).toBeCloseTo(-5, 12);
    expect(adverseMean(outcomes, 1)).toBeCloseTo(4, 12);
    expect(adverseMean([], 0.2)).toBe(0);
});
