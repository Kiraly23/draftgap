import { describe, expect, it } from "bun:test";
import { Role, ROLES } from "../models/Role";
import { Dataset } from "../models/dataset/Dataset";
import { ChampionData } from "../models/dataset/ChampionData";
import { defaultChampionRoleData } from "../models/dataset/ChampionRoleData";
import {
    AnalyzeDraftConfig,
    analyzeDraft,
    DraftResult,
    TermWeights,
} from "./analysis";
import { getPriorGames, resolvePublishedPriorGames } from "../risk/risk-level";
import { getStats } from "./utils";
import {
    getMarginalizedSuggestions,
    getSuggestions,
    Suggestion,
} from "./suggestions";
import { singleTeamComp } from "./team-comp";
import { ratingStandardError } from "../rating/uncertainty";
import { anticipateEnemyResponse } from "./anticipation";
import { PersonalStats, personalStatsKey } from "./personal-stats";
import { rolePickrates, transferableShare } from "./pickrate";
import { championTerm } from "./explain";
import { compareChoices, rankedChoices, resolvePair } from "./choices";
import { recommend, type PickRules } from "./recommendation";

// Deterministic PRNG so the synthetic dataset is stable across runs
function createRandom(seed: number) {
    let state = seed;
    return () => {
        state = (state * 1664525 + 1013904223) % 4294967296;
        return state / 4294967296;
    };
}

const CHAMPION_KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"];

function createSyntheticDataset(seed: number): Dataset {
    const random = createRandom(seed);
    const championData: Record<string, ChampionData> = {};

    for (const key of CHAMPION_KEYS) {
        const statsByRole = {} as ChampionData["statsByRole"];
        for (const role of ROLES) {
            const roleData = defaultChampionRoleData();
            roleData.games = Math.floor(random() * 10000) + 500;
            roleData.wins = Math.floor(roleData.games * (0.4 + random() * 0.2));
            for (const otherRole of ROLES) {
                for (const otherKey of CHAMPION_KEYS) {
                    if (otherKey === key) continue;
                    const games = Math.floor(random() * 1000) + 50;
                    const wins = Math.floor(games * (0.4 + random() * 0.2));
                    roleData.matchup[otherRole][otherKey] = {
                        championKey: otherKey,
                        games,
                        wins,
                    };
                    roleData.synergy[otherRole][otherKey] = {
                        championKey: otherKey,
                        games,
                        wins,
                    };
                }
            }
            statsByRole[role] = roleData;
        }
        championData[key] = {
            id: `Champion${key}`,
            key,
            name: `Champion ${key}`,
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

// The pre-optimization implementation: re-analyze the full draft for every
// candidate. Kept here as the reference the delta version must match.
function getSuggestionsBruteForce(
    dataset: Dataset,
    synergyMatchupDataset: Dataset,
    team: Map<Role, string>,
    enemy: Map<Role, string>,
    config: AnalyzeDraftConfig,
) {
    const remainingRoles = ROLES.filter((role) => !team.has(role));
    const enemyChampions = new Set(enemy.values());
    const allyChampions = new Set(team.values());

    const suggestions: Suggestion[] = [];

    for (const championKey of Object.keys(dataset.championData)) {
        if (enemyChampions.has(championKey) || allyChampions.has(championKey))
            continue;

        for (const role of remainingRoles) {
            if (
                (getStats(synergyMatchupDataset, championKey, role).games /
                    30) *
                    7 <
                config.minGames
            )
                continue;

            team.set(role, championKey);
            const draftResult = analyzeDraft(
                dataset,
                synergyMatchupDataset,
                team,
                enemy,
                config,
            );
            team.delete(role);

            suggestions.push({ championKey, role, draftResult });
        }
    }

    return suggestions.sort(
        (a, b) => b.draftResult.winrate - a.draftResult.winrate,
    );
}

function laneMatchupRating(suggestion: Suggestion) {
    return (
        suggestion.draftResult.matchupRating.matchupResults.find(
            (m) => m.roleA === suggestion.role && m.roleB === suggestion.role,
        )?.rating ?? null
    );
}

function expectSameResults(actual: Suggestion[], expected: Suggestion[]) {
    expect(actual.length).toBe(expected.length);

    const byKey = (suggestions: Suggestion[]) =>
        new Map(
            suggestions.map((s) => [`${s.championKey}/${s.role}`, s] as const),
        );
    const actualByKey = byKey(actual);
    const expectedByKey = byKey(expected);

    for (const [key, expectedSuggestion] of expectedByKey) {
        const actualSuggestion = actualByKey.get(key);
        expect(actualSuggestion).toBeDefined();

        const a = actualSuggestion!.draftResult;
        const e = expectedSuggestion.draftResult;
        const ratings = (r: DraftResult) => [
            r.totalRating,
            r.winrate,
            r.allyChampionRating.totalRating,
            r.enemyChampionRating.totalRating,
            r.allyDuoRating.totalRating,
            r.enemyDuoRating.totalRating,
            r.matchupRating.totalRating,
        ];
        const actualRatings = ratings(a);
        ratings(e).forEach((rating, i) => {
            expect(actualRatings[i]).toBeCloseTo(rating, 9);
        });

        expect(a.allyChampionRating.championResults.length).toBe(
            e.allyChampionRating.championResults.length,
        );
        expect(a.allyDuoRating.duoResults.length).toBe(
            e.allyDuoRating.duoResults.length,
        );
        expect(a.matchupRating.matchupResults.length).toBe(
            e.matchupRating.matchupResults.length,
        );

        const actualLaneMatchup = laneMatchupRating(actualSuggestion!);
        const expectedLaneMatchup = laneMatchupRating(expectedSuggestion);
        if (expectedLaneMatchup === null) {
            expect(actualLaneMatchup).toBeNull();
        } else {
            expect(actualLaneMatchup).toBeCloseTo(expectedLaneMatchup, 9);
        }
    }
}

const baseConfig: AnalyzeDraftConfig = {
    ignoreChampionWinrates: false,
    riskLevel: "medium",
    minGames: 0,
};

describe("draft choices", () => {
    const data = createSyntheticDataset(42);
    const history = createSyntheticDataset(1337);
    const rows = getSuggestions(data, history, new Map(), new Map(), baseConfig);
    const picks = rows.filter((s) => s.role === Role.Top);
    const rules: PickRules = {
        bans: new Set(), playerRole: Role.Top, objective: "solid",
        favourite: () => false, mastery: () => 0,
    };

    it("keeps the recommended pick first and offers distinct alternatives in its role", () => {
        const [one, two, three] = picks;
        const pick = { suggestion: three, reason: "favourite" as const, contenderCount: 3 };
        const choices = rankedChoices([...rows].reverse(), pick);
        expect(choices.slice(0, 3)).toEqual([three, one, two]);
        expect(choices.every((s) => s.role === Role.Top)).toBe(true);
        expect(choices).toHaveLength(picks.length);
    });

    it("uses only legal picks and handles zero or one remaining option", () => {
        const owned = new Set(picks.slice(0, 2).map((s) => s.championKey));
        const bans = new Set([picks[0].championKey]);
        const one = recommend(picks, { ...rules, owned, bans });
        const choices = rankedChoices(one.legal, one.pick);
        expect(choices).toEqual([picks[1]]);
        expect(resolvePair(choices)).toBeUndefined();
        bans.add(picks[1].championKey);
        const none = recommend(picks, { ...rules, owned, bans });
        expect(rankedChoices(none.legal, none.pick)).toEqual([]);
    });

    it("replaces an unavailable choice and keeps the remaining pick on its side", () => {
        const [a, b, c] = picks;
        const refreshed = { ...b };
        const pair = resolvePair([refreshed, c], a.championKey, b.championKey)!;
        expect(pair[0]).toBe(c);
        expect(pair[1]).toBe(refreshed);
        expect(resolvePair([a, b], a.championKey, a.championKey)).toEqual([a, b]);
    });

    it("accounts for all weighted terms across role assignments, even with a personal bonus", () => {
        const pool = getMarginalizedSuggestions(data, history,
            singleTeamComp(new Map([[Role.Jungle, "1"]])),
            [
                { comp: new Map([[Role.Middle, "3"]]), probability: 0.6 },
                { comp: new Map([[Role.Support, "3"]]), probability: 0.4 },
            ],
            {
                ...baseConfig, playerRole: Role.Top,
                weights: { champion: 0.8, duo: 0.35, matchup: 1.1 },
                personalStats: { edges: { "2:0": edge(12, 6) }, practice: {} },
            },
        ).filter((s) => s.role === Role.Top);
        const a = pool.find((s) => s.championKey === "2")!;
        const b = pool.find((s) => s.championKey === "4")!;
        const result = compareChoices(a, b)!;
        expect(result.champion + result.duo + result.matchup).toBeCloseTo(
            a.draftResult.totalRating - b.draftResult.totalRating, 9,
        );
        expect(result.gap).toBeCloseTo((a.draftResult.winrate - b.draftResult.winrate) * 100, 9);
        const reverse = compareChoices(b, a)!;
        for (const key of ["champion", "duo", "matchup", "gap"] as const)
            expect(result[key]).toBeCloseTo(-reverse[key], 9);
        expect(result.close).toBe(reverse.close);
    });

    it("refuses a breakdown for a duplicate, a different role or mismatched scenarios", () => {
        const [a, b] = picks;
        expect(compareChoices(a, a)).toBeUndefined();
        expect(compareChoices(a, { ...b, role: Role.Jungle })).toBeUndefined();
        expect(compareChoices(a, { ...b, effects: undefined })).toBeUndefined();
        const effect = b.effects![0];
        expect(compareChoices(a, { ...b, effects: [effect, { ...effect, scenario: 9 }] })).toBeUndefined();
    });
});

describe("getSuggestions", () => {
    const dataset = createSyntheticDataset(42);
    const dataset30Days = createSyntheticDataset(1337);

    const drafts: [string, Map<Role, string>, Map<Role, string>][] = [
        ["empty draft", new Map(), new Map()],
        [
            "partial draft",
            new Map<Role, string>([
                [Role.Top, "1"],
                [Role.Jungle, "2"],
            ]),
            new Map<Role, string>([
                [Role.Middle, "3"],
                [Role.Support, "4"],
            ]),
        ],
        [
            "four picks each",
            new Map<Role, string>([
                [Role.Top, "1"],
                [Role.Jungle, "2"],
                [Role.Middle, "5"],
                [Role.Bottom, "6"],
            ]),
            new Map<Role, string>([
                [Role.Top, "7"],
                [Role.Jungle, "8"],
                [Role.Middle, "3"],
                [Role.Support, "4"],
            ]),
        ],
    ];

    for (const [name, team, enemy] of drafts) {
        it(`matches the brute-force implementation (${name})`, () => {
            expectSameResults(
                getSuggestions(dataset, dataset30Days, team, enemy, baseConfig),
                getSuggestionsBruteForce(
                    dataset,
                    dataset30Days,
                    team,
                    enemy,
                    baseConfig,
                ),
            );
        });
    }

    it("matches the brute-force implementation with ignoreChampionWinrates", () => {
        const [, team, enemy] = drafts[1];
        const config: AnalyzeDraftConfig = {
            ...baseConfig,
            ignoreChampionWinrates: true,
        };
        expectSameResults(
            getSuggestions(dataset, dataset30Days, team, enemy, config),
            getSuggestionsBruteForce(
                dataset,
                dataset30Days,
                team,
                enemy,
                config,
            ),
        );
    });

    it("leaves out the picks under the minimum pickrate, and only those", () => {
        const [, team, enemy] = drafts[1];
        const pickrate = rolePickrates(dataset30Days);
        const all = getSuggestions(dataset, dataset30Days, team, enemy, baseConfig);
        const rates = all.map((s) => pickrate(s.championKey, s.role)).sort();
        const threshold = rates[Math.floor(rates.length / 2)];

        const kept = getSuggestions(dataset, dataset30Days, team, enemy, {
            ...baseConfig,
            minPickrate: threshold,
        });

        expect(kept.length).toBeGreaterThan(0);
        expect(kept.length).toBeLessThan(all.length);
        expectSameResults(
            kept,
            all.filter((s) => pickrate(s.championKey, s.role) >= threshold),
        );
    });

    it("keeps only the transferable share of a champion advantage, never of a deficit", () => {
        const [, team, enemy] = drafts[1];
        const pickrate = rolePickrates(dataset30Days);
        const half = 0.2;
        const key = (s: { championKey: string; role: Role }) =>
            `${s.championKey}:${s.role}`;
        const plain = new Map(
            getSuggestions(dataset, dataset30Days, team, enemy, baseConfig).map(
                (s) => [key(s), s],
            ),
        );
        const discounted = getSuggestions(dataset, dataset30Days, team, enemy, {
            ...baseConfig,
            pickrateHalf: half,
        });

        let cut = 0;
        for (const s of discounted) {
            const before = championTerm(plain.get(key(s))!)!;
            const after = championTerm(s)!;
            if (before.rating > 0) {
                const share = transferableShare(
                    pickrate(s.championKey, s.role),
                    half,
                );
                expect(after.rating).toBeCloseTo(before.rating * share, 9);
                expect(s.draftResult.totalRating).toBeCloseTo(
                    plain.get(key(s))!.draftResult.totalRating -
                        before.rating * (1 - share),
                    9,
                );
                cut++;
            } else {
                expect(after.rating).toBe(before.rating);
            }
        }
        expect(cut).toBeGreaterThan(0);
    });

    it("weighs by pickrate in every role of your team, not only yours", () => {
        const [, team, enemy] = drafts[1];
        const key = (s: { championKey: string; role: Role }) =>
            `${s.championKey}:${s.role}`;
        const mine = Role.Bottom;
        const plain = new Map(
            getSuggestions(dataset, dataset30Days, team, enemy, {
                ...baseConfig,
                playerRole: mine,
            }).map((s) => [key(s), s]),
        );
        const discounted = getSuggestions(dataset, dataset30Days, team, enemy, {
            ...baseConfig,
            playerRole: mine,
            pickrateHalf: 0.2,
        });
        const others = discounted.filter(
            (s) =>
                s.role !== mine &&
                championTerm(plain.get(key(s))!)!.rating > 0,
        );
        expect(others.length).toBeGreaterThan(0);
        for (const s of others) {
            expect(championTerm(s)!.rating).toBeLessThan(
                championTerm(plain.get(key(s))!)!.rating,
            );
        }
    });

    it("matches the brute-force implementation with a minGames threshold", () => {
        const [, team, enemy] = drafts[1];
        const config: AnalyzeDraftConfig = { ...baseConfig, minGames: 500 };
        expectSameResults(
            getSuggestions(dataset, dataset30Days, team, enemy, config),
            getSuggestionsBruteForce(
                dataset,
                dataset30Days,
                team,
                enemy,
                config,
            ),
        );
    });
});

const edge = (rating: number, noise: number) => ({
    rating, noise, ratingStdError: 20, reliability: 0.3,
    games: 100, wins: 55, effectiveGames: 90, expected: 0.5,
});

describe("personal stats", () => {
    const dataset = createSyntheticDataset(42);
    const dataset30Days = createSyntheticDataset(1337);
    const team = new Map<Role, string>([[Role.Top, "1"]]);
    const enemy = new Map<Role, string>([[Role.Middle, "3"]]);

    const withPersonal = (personalStats: PersonalStats) =>
        new Map(
            getSuggestions(dataset, dataset30Days, team, enemy, {
                ...baseConfig,
                personalStats,
            }).map((s) => [
                `${s.championKey}:${s.role}`,
                s.draftResult.totalRating,
            ]),
        );
    const baseline = new Map(
        getSuggestions(dataset, dataset30Days, team, enemy, baseConfig).map(
            (s) => [`${s.championKey}:${s.role}`, s.draftResult.totalRating],
        ),
    );

    const key = personalStatsKey("2", Role.Middle);

    it("does nothing for a champion you never played", () => {
        const ratings = withPersonal({ edges: {}, practice: {} });
        for (const [other, rating] of baseline)
            expect(ratings.get(other)!).toBeCloseTo(rating, 9);
    });

    it("moves only the champion you have an edge on, by that edge", () => {
        for (const rating of [15, -15]) {
            const ratings = withPersonal({
                edges: { [key]: edge(rating, 5) },
                practice: {},
            });
            for (const [other, before] of baseline)
                expect(ratings.get(other)! - before).toBeCloseTo(
                    other === key ? rating : 0,
                    9,
                );
        }
    });

    it("carries the luck of your games into the uncertainty", () => {
        const errorFor = (personalStats?: PersonalStats) =>
            getSuggestions(dataset, dataset30Days, team, enemy, {
                ...baseConfig,
                personalStats,
            }).find((s) => `${s.championKey}:${s.role}` === key)!.draftResult
                .ratingStdError;
        expect(
            errorFor({ edges: { [key]: edge(0, 8) }, practice: {} }) ** 2 -
                errorFor() ** 2,
        ).toBeCloseTo(64, 6);
    });

    it("keeps more of a rare pick's strength the better you know it", () => {
        const strength = (points: number, pickrateHalf: number) =>
            getSuggestions(dataset, dataset30Days, team, enemy, {
                ...baseConfig,
                pickrateHalf,
                personalStats: { edges: {}, practice: { [strong]: points } },
            }).find((s) => `${s.championKey}:${s.role}` === strong)!
                .effects![0].terms!.champion;
        const strong = getSuggestions(dataset, dataset30Days, team, enemy, baseConfig)
            .filter((s) => s.effects![0].terms!.champion > 1)
            .map((s) => `${s.championKey}:${s.role}`)[0];
        const full = strength(0, 0);
        const none = strength(0, 10);
        expect(none).toBeLessThan(full);
        expect(strength(5_000, 10)).toBeCloseTo((full + none) / 2, 9);
        expect(strength(10_000, 10)).toBeCloseTo(full, 9);
        expect(strength(900_000, 10)).toBeCloseTo(full, 9);
    });

    it("suggests a champion asked for however rarely it is played", () => {
        const found = (config: object) =>
            getSuggestions(dataset, dataset30Days, team, enemy, {
                ...baseConfig,
                minGames: Infinity,
                ...config,
            }).map((s) => `${s.championKey}:${s.role}`);
        const alwaysSuggest = ["2"];
        expect(found({ alwaysSuggest })).toEqual([]);
        expect(found({ alwaysSuggest, playerRole: Role.Middle })).toEqual([key]);
    });
});

describe("anticipateEnemyResponse", () => {
    const dataset = createSyntheticDataset(42);
    const dataset30Days = createSyntheticDataset(1337);
    const team = new Map<Role, string>([[Role.Top, "1"]]);
    const enemy = new Map<Role, string>([[Role.Middle, "3"]]);

    const suggestions = getSuggestions(
        dataset,
        dataset30Days,
        team,
        enemy,
        baseConfig,
    );

    it("annotates the top candidates and leaves the rest untouched", () => {
        const anticipated = anticipateEnemyResponse(
            dataset,
            dataset30Days,
            suggestions,
            team,
            enemy,
            baseConfig,
            { candidateCount: 5, responseCount: 3 },
        );

        expect(anticipated.length).toBe(suggestions.length);
        for (let i = 0; i < 5; i++) {
            expect(anticipated[i].anticipatedWinrate).toBeDefined();
            expect(anticipated[i].anticipatedWinrate).toBeGreaterThan(0);
            expect(anticipated[i].anticipatedWinrate).toBeLessThan(1);
            // Identity is preserved, only the annotation is added
            expect(anticipated[i].championKey).toBe(suggestions[i].championKey);
        }
        for (let i = 5; i < anticipated.length; i++) {
            expect(anticipated[i].anticipatedWinrate).toBeUndefined();
        }
    });

    it("lowers the winrate, since the enemy answers with a good pick", () => {
        const anticipated = anticipateEnemyResponse(
            dataset,
            dataset30Days,
            suggestions,
            team,
            enemy,
            baseConfig,
            { candidateCount: 5, responseCount: 3 },
        );

        for (const suggestion of anticipated.slice(0, 5)) {
            expect(suggestion.anticipatedWinrate!).toBeLessThan(
                suggestion.draftResult.winrate,
            );
        }
    });

    it("spends its budget on the suggestions the filter shows", () => {
        const anticipated = anticipateEnemyResponse(
            dataset,
            dataset30Days,
            suggestions,
            team,
            enemy,
            baseConfig,
            {
                candidateCount: 4,
                responseCount: 3,
                eligible: (s) => s.role === Role.Support,
            },
        );

        const annotated = anticipated.filter(
            (s) => s.anticipatedWinrate !== undefined,
        );
        expect(annotated.length).toBe(4);
        // Without the filter these would have gone to whatever ranked highest
        for (const s of annotated) {
            expect(s.role).toBe(Role.Support);
        }
        // The full list comes back in its original order
        expect(anticipated.length).toBe(suggestions.length);
        anticipated.forEach((s, i) => {
            expect(s.championKey).toBe(suggestions[i].championKey);
            expect(s.role).toBe(suggestions[i].role);
        });
    });

    it("never credits the enemy with a banned answer", () => {
        // Ban the champions the enemy would otherwise answer with
        const probe = anticipateEnemyResponse(
            dataset,
            dataset30Days,
            suggestions,
            team,
            enemy,
            baseConfig,
            { candidateCount: 1, responseCount: 3 },
        );
        const unbanned = probe[0].anticipatedWinrate!;

        const enemyBest = getSuggestions(
            dataset,
            dataset30Days,
            enemy,
            new Map([
                ...team,
                [suggestions[0].role, suggestions[0].championKey],
            ]),
            baseConfig,
        )
            .slice(0, 3)
            .map((s) => s.championKey);

        const withBans = anticipateEnemyResponse(
            dataset,
            dataset30Days,
            suggestions,
            team,
            enemy,
            baseConfig,
            { candidateCount: 1, responseCount: 3, bans: enemyBest },
        );

        // Denied their best answers, the enemy hurts you less
        expect(withBans[0].anticipatedWinrate!).toBeGreaterThan(unbanned);
    });

    it("ignores bans that are not among the answers", () => {
        const options = { candidateCount: 2, responseCount: 3 } as const;
        const plain = anticipateEnemyResponse(
            dataset,
            dataset30Days,
            suggestions,
            team,
            enemy,
            baseConfig,
            options,
        );
        const irrelevant = anticipateEnemyResponse(
            dataset,
            dataset30Days,
            suggestions,
            team,
            enemy,
            baseConfig,
            { ...options, bans: ["does-not-exist"] },
        );
        expect(irrelevant[0].anticipatedWinrate!).toBeCloseTo(
            plain[0].anticipatedWinrate!,
            9,
        );
    });

    it("does nothing once the enemy team is full", () => {
        const fullEnemy = new Map<Role, string>([
            [Role.Top, "6"],
            [Role.Jungle, "7"],
            [Role.Middle, "3"],
            [Role.Bottom, "8"],
            [Role.Support, "9"],
        ]);
        const against = getSuggestions(
            dataset,
            dataset30Days,
            team,
            fullEnemy,
            baseConfig,
        );
        const anticipated = anticipateEnemyResponse(
            dataset,
            dataset30Days,
            against,
            team,
            fullEnemy,
            baseConfig,
        );
        expect(anticipated).toBe(against);
    });
});

describe("uncertainty", () => {
    const dataset = createSyntheticDataset(42);
    const dataset30Days = createSyntheticDataset(1337);
    const [, team, enemy] = [
        "",
        new Map<Role, string>([[Role.Top, "1"]]),
        new Map<Role, string>([[Role.Middle, "3"]]),
    ] as const;

    it("reports a positive standard error for every suggestion", () => {
        const suggestions = getSuggestions(
            dataset,
            dataset30Days,
            team,
            enemy,
            baseConfig,
        );
        expect(suggestions.length).toBeGreaterThan(0);
        for (const s of suggestions) {
            expect(s.draftResult.ratingStdError).toBeGreaterThan(0);
            expect(s.draftResult.winrateStdError).toBeGreaterThan(0);
            // A draft-level uncertainty above 20 winrate points would mean the
            // propagation is broken, not that the data is noisy.
            expect(s.draftResult.winrateStdError).toBeLessThan(0.2);
        }
    });

    it("shrinks the standard error as the sample grows", () => {
        const prior = 1000;
        const errors = [10, 100, 1000, 10000].map((games) =>
            ratingStandardError(games, prior, 0.5),
        );
        // Peaks when observed games are comparable to the prior, then decays
        expect(errors[0]).toBeLessThan(errors[1]);
        expect(errors[3]).toBeLessThan(errors[2]);
        expect(ratingStandardError(0, prior, 0.5)).toBe(0);
    });

    it("grows the standard error when the risk level trusts small samples", () => {
        const cautious = getSuggestions(dataset, dataset30Days, team, enemy, {
            ...baseConfig,
            riskLevel: "very-low",
        });
        const risky = getSuggestions(dataset, dataset30Days, team, enemy, {
            ...baseConfig,
            riskLevel: "very-high",
        });
        const meanError = (suggestions: Suggestion[]) =>
            suggestions.reduce(
                (sum, s) => sum + s.draftResult.ratingStdError,
                0,
            ) / suggestions.length;
        expect(meanError(risky)).toBeGreaterThan(meanError(cautious));
    });
});

describe("term weights", () => {
    const dataset = createSyntheticDataset(42);
    const dataset30Days = createSyntheticDataset(1337);
    const team = new Map<Role, string>([[Role.Top, "1"]]);
    const enemy = new Map<Role, string>([[Role.Middle, "3"]]);

    const ratingsFor = (weights?: Partial<TermWeights>) =>
        new Map(
            getSuggestions(dataset, dataset30Days, team, enemy, {
                ...baseConfig,
                weights,
            }).map((s) => [
                `${s.championKey}:${s.role}`,
                s.draftResult.totalRating,
            ]),
        );

    it("defaults to the plain sum of every block", () => {
        const implicit = ratingsFor(undefined);
        const explicit = ratingsFor({ champion: 1, duo: 1, matchup: 1 });
        for (const [key, rating] of implicit) {
            expect(explicit.get(key)!).toBeCloseTo(rating, 9);
        }
    });

    it("drops a block entirely when its weight is zero", () => {
        const suggestions = getSuggestions(
            dataset,
            dataset30Days,
            team,
            enemy,
            {
                ...baseConfig,
                weights: { duo: 0, matchup: 0 },
            },
        );
        for (const s of suggestions) {
            const championsOnly =
                s.draftResult.allyChampionRating.totalRating -
                s.draftResult.enemyChampionRating.totalRating;
            expect(s.draftResult.totalRating).toBeCloseTo(championsOnly, 9);
        }
    });

    it("scales each block independently", () => {
        const full = ratingsFor({ champion: 1, duo: 1, matchup: 1 });
        const noDuo = ratingsFor({ champion: 1, duo: 0, matchup: 1 });
        const halfDuo = ratingsFor({ champion: 1, duo: 0.5, matchup: 1 });

        for (const [key, fullRating] of full) {
            expect(halfDuo.get(key)!).toBeCloseTo(
                (noDuo.get(key)! + fullRating) / 2,
                9,
            );
        }
    });

    it("shrinks the uncertainty along with the block it scales", () => {
        const errorFor = (weights: Partial<TermWeights>) =>
            getSuggestions(dataset, dataset30Days, team, enemy, {
                ...baseConfig,
                weights,
            })[0].draftResult.ratingStdError;

        expect(errorFor({ matchup: 0 })).toBeLessThan(errorFor({ matchup: 1 }));
    });
});

describe("prior games", () => {
    it("scales every block with the risk level, keeping their balance", () => {
        const medium = getPriorGames("medium");
        const cautious = getPriorGames("very-low");

        expect(cautious.champion / medium.champion).toBeCloseTo(3, 9);
        expect(cautious.duo / medium.duo).toBeCloseTo(3, 9);
        expect(cautious.laneMatchup / medium.laneMatchup).toBeCloseTo(3, 9);
        expect(cautious.crossMatchup / medium.crossMatchup).toBeCloseTo(3, 9);
    });

    it("trusts duo data less than matchup data", () => {
        // Duo effects are smaller and noisier, so they need a stronger prior
        const { duo, laneMatchup, crossMatchup } = getPriorGames("medium");
        expect(duo).toBeGreaterThan(laneMatchup);
        expect(duo).toBeGreaterThan(crossMatchup);
    });

    it("trusts the lane opponent more than a cross-role one", () => {
        // The lane effect is larger and better measured, so it is shrunk less
        const { laneMatchup, crossMatchup } = getPriorGames("medium");
        expect(laneMatchup).toBeLessThan(crossMatchup);
    });

    it("keeps the historical champion prior at medium risk", () => {
        expect(getPriorGames("medium").champion).toBe(1000);
    });

    it("reads a legacy dataset's single matchup prior for both", () => {
        const resolved = resolvePublishedPriorGames({
            matchup: 900,
            duo: 4000,
        });
        expect(resolved.laneMatchup).toBe(900);
        expect(resolved.crossMatchup).toBe(900);
        expect(resolved.duo).toBe(4000);
    });

    it("prefers the split values when a dataset carries them", () => {
        const resolved = resolvePublishedPriorGames({
            matchup: 900,
            laneMatchup: 500,
            crossMatchup: 1500,
        });
        expect(resolved.laneMatchup).toBe(500);
        expect(resolved.crossMatchup).toBe(1500);
    });
});

describe("getMarginalizedSuggestions", () => {
    const dataset = createSyntheticDataset(42);
    const dataset30Days = createSyntheticDataset(1337);

    it("recalculating just one role matches the full draft even for flex picks", () => {
        const allies = singleTeamComp(new Map<Role, string>([[Role.Top, "1"]]));
        const flex = [
            { comp: new Map<Role, string>([[Role.Bottom, "2"]]), probability: 0.6 },
            { comp: new Map<Role, string>([[Role.Support, "2"]]), probability: 0.4 },
        ];
        for (const enemies of [singleTeamComp(flex[0].comp), flex]) {
            const score = (role?: Role) =>
                getMarginalizedSuggestions(
                    dataset, dataset30Days, allies, enemies, baseConfig, role,
                );
            const all = score();
            expect(all.length).toBeGreaterThan(0);
            for (const role of ROLES)
                expect(score(role)).toEqual(all.filter((s) => s.role === role));
        }
    });

    it("falls back to the plain suggestions with a single comp on each side", () => {
        const team = new Map<Role, string>([[Role.Top, "1"]]);
        const enemy = new Map<Role, string>([[Role.Middle, "3"]]);

        const marginalized = getMarginalizedSuggestions(
            dataset,
            dataset30Days,
            singleTeamComp(team),
            singleTeamComp(enemy),
            baseConfig,
        );
        const plain = getSuggestions(
            dataset,
            dataset30Days,
            team,
            enemy,
            baseConfig,
        );
        expectSameResults(marginalized, plain);
    });

    it("averages the rating over the enemy role hypotheses", () => {
        const team = singleTeamComp(new Map<Role, string>([[Role.Top, "1"]]));
        const enemyAsMid = new Map<Role, string>([[Role.Middle, "3"]]);
        const enemyAsSupport = new Map<Role, string>([[Role.Support, "3"]]);

        const marginalized = getMarginalizedSuggestions(
            dataset,
            dataset30Days,
            team,
            [
                { comp: enemyAsMid, probability: 0.6 },
                { comp: enemyAsSupport, probability: 0.4 },
            ],
            baseConfig,
        );

        const asMid = new Map(
            getSuggestions(
                dataset,
                dataset30Days,
                team[0].comp,
                enemyAsMid,
                baseConfig,
            ).map((s) => [`${s.championKey}:${s.role}`, s.draftResult]),
        );
        const asSupport = new Map(
            getSuggestions(
                dataset,
                dataset30Days,
                team[0].comp,
                enemyAsSupport,
                baseConfig,
            ).map((s) => [`${s.championKey}:${s.role}`, s.draftResult]),
        );

        expect(marginalized.length).toBeGreaterThan(0);
        for (const s of marginalized) {
            const key = `${s.championKey}:${s.role}`;
            const mid = asMid.get(key);
            const support = asSupport.get(key);
            if (!mid || !support) continue;

            expect(s.draftResult.totalRating).toBeCloseTo(
                0.6 * mid.totalRating + 0.4 * support.totalRating,
                9,
            );
        }
    });

    it("widens the standard error when the hypotheses disagree", () => {
        const team = singleTeamComp(new Map<Role, string>([[Role.Top, "1"]]));
        const enemyAsMid = new Map<Role, string>([[Role.Middle, "3"]]);
        const enemyAsSupport = new Map<Role, string>([[Role.Support, "3"]]);

        const certain = getMarginalizedSuggestions(
            dataset,
            dataset30Days,
            team,
            singleTeamComp(enemyAsMid),
            baseConfig,
        );
        const ambiguous = getMarginalizedSuggestions(
            dataset,
            dataset30Days,
            team,
            [
                { comp: enemyAsMid, probability: 0.5 },
                { comp: enemyAsSupport, probability: 0.5 },
            ],
            baseConfig,
        );

        const certainByKey = new Map(
            certain.map((s) => [
                `${s.championKey}:${s.role}`,
                s.draftResult.ratingStdError,
            ]),
        );
        let compared = 0;
        for (const s of ambiguous) {
            const certainError = certainByKey.get(`${s.championKey}:${s.role}`);
            if (certainError === undefined) continue;
            expect(s.draftResult.ratingStdError).toBeGreaterThanOrEqual(
                certainError - 1e-9,
            );
            compared++;
        }
        expect(compared).toBeGreaterThan(0);
    });

    it("only counts a candidate in the comps where its role is free", () => {
        const team = singleTeamComp(new Map<Role, string>());
        // Champion 3 is mid in one hypothesis, support in the other
        const suggestions = getMarginalizedSuggestions(
            dataset,
            dataset30Days,
            team,
            [
                {
                    comp: new Map<Role, string>([[Role.Middle, "3"]]),
                    probability: 0.5,
                },
                {
                    comp: new Map<Role, string>([[Role.Support, "3"]]),
                    probability: 0.5,
                },
            ],
            baseConfig,
        );

        // The enemy champion is never suggested for our own team
        expect(suggestions.some((s) => s.championKey === "3")).toBe(false);
        // Both mid and support remain pickable for the other champions
        expect(suggestions.some((s) => s.role === Role.Middle)).toBe(true);
        expect(suggestions.some((s) => s.role === Role.Support)).toBe(true);
    });
});
