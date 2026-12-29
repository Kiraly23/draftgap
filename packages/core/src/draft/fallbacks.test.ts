import { describe, expect, test } from "bun:test";
import { defaultChampionRoleData } from "../models/dataset/ChampionRoleData";
import type { Dataset } from "../models/dataset/Dataset";
import { ROLES } from "../models/Role";
import type { AnalyzeDraftConfig } from "./analysis";
import { facing, fallbacks, type Outcome } from "./fallbacks";
import { protectiveBans } from "./protect";
import { ratingToWinrate, winrateToRating } from "../rating/ratings";
import { adviseMe, MASTERY_CAP } from "./advice";
import { suggestBans } from "./bans";
import { recommend } from "./recommendation";
import { getMarginalizedSuggestions, type Suggestion } from "./suggestions";
import { singleTeamComp, topTeamComps } from "./team-comp";
import { getTeamComps } from "../role/role-predictor";

const config: AnalyzeDraftConfig = {
    ignoreChampionWinrates: false,
    riskLevel: "medium",
    minGames: 0,
};
/** `a` wins this often against `b`, 50 % when absent. */
function world(
    winrates: Record<string, Record<string, number>>,
    games: Record<string, number> = {},
): Dataset {
    const keys = ["plan", "other", "hard", "soft", "rare", "even"];
    const winrate = (a: string, b: string) =>
        winrates[a]?.[b] ?? 1 - (winrates[b]?.[a] ?? 0.5);
    const stats = (key: string) => {
        const played = games[key] ?? 20_000;
        const data = { ...defaultChampionRoleData(), games: played, wins: played / 2 };
        for (const other of keys)
            if (other !== key)
                for (const enemy of ROLES)
                    data.matchup[enemy][other] = {
                        championKey: other,
                        games: 50_000,
                        wins: 50_000 * winrate(key, other),
                    };
        return data;
    };
    return {
        version: "test",
        date: "",
        championData: Object.fromEntries(
            keys.map((key) => [
                key,
                {
                    key, id: key, name: key, i18n: {},
                    statsByRole: Object.fromEntries(
                        ROLES.map((role) => [role, stats(key)]),
                    ),
                },
            ]),
        ),
    } as unknown as Dataset;
}
const data = world(
    { plan: { hard: 0.4, soft: 0.47, rare: 0.35 } },
    { rare: 200 },
);
const names = (bans: { championKey: string }[]) => bans.map((b) => b.championKey);

describe("bans qui protègent un pick", () => {
    test("le contre probable passe avant le contre rare, même plus dur", () => {
        const bans = protectiveBans(data, "plan", 0, [], [], config);
        expect(names(bans)).toEqual(["hard", "soft", "rare"].filter((k) =>
            names(bans).includes(k)));
        expect(bans[0].championKey).toBe("hard");
        expect(bans[0].saved).toBeGreaterThan(0);
        expect(bans[0].saved).toBeGreaterThan(
            bans.find((b) => b.championKey === "rare")?.saved ?? 0,
        );
    });
    test("ni un champion déjà banni, ni un de ton camp", () => {
        expect(
            names(protectiveBans(data, "plan", 0, [], [], config, ["hard"])),
        ).not.toContain("hard");
        expect(
            names(
                protectiveBans(
                    data, "plan", 0, [], [], config, [], new Set(["hard"]),
                ),
            ),
        ).not.toContain("hard");
    });
    test("rien à protéger quand l'adversaire a déjà choisi, ou sans contre", () => {
        const picked = [{ comp: new Map([[0 as const, "even"]]), probability: 1 }];
        expect(protectiveBans(data, "plan", 0, [], picked, config)).toEqual([]);
        expect(protectiveBans(world({}), "plan", 0, [], [], config)).toEqual([]);
    });
});

const row = (championKey: string, winrate = 0.5) =>
    ({
        championKey,
        role: 0,
        draftResult: { totalRating: 0, ratingStdError: 1, winrate },
        effects: [{ scenario: 0, weight: 1, rating: 0, variance: 1 }],
    }) as unknown as Suggestion;
const outcome = (key: string, tied: string[] = []): Outcome => ({
    pick: {
        suggestion: row(key),
        reason: "best",
        contenderCount: 1 + tied.length,
    },
    keepable: new Set([key, ...tied]),
    outside: false,
});

describe("plans B", () => {
    test("un contre révélé change les scores par son seul matchup", () => {
        const rows = facing(
            [row("plan"), row("other"), row("hard")],
            data,
            { championKey: "hard", role: 0 },
            config,
        );
        expect(rows.map((r) => r.championKey)).toEqual(["plan", "other"]);
        const [plan, other] = rows;
        expect(plan.draftResult.totalRating).toBeLessThan(-20);
        expect(plan.draftResult.winrate).toBeLessThan(0.48);
        expect(other.draftResult.totalRating).toBeCloseTo(0, 5);
        expect(plan.effects![0].rating).toBe(plan.draftResult.totalRating);
        expect(plan.effects![0].variance).toBeGreaterThan(1);
    });
    const base = {
        planned: "plan",
        counters: ["hard"],
        gone: () => outcome("other"),
        countered: () => outcome("other"),
    };
    test("un remplaçant par cas", () => {
        expect(
            fallbacks(base).map((f) => [f.when, f.championKey, f.instead]),
        ).toEqual([
            ["gone", "plan", "other"],
            ["countered", "hard", "other"],
        ]);
    });
    test("un ban et un pick adverse peuvent appeler deux remplaçants différents", () => {
        const month = world({ plan: { other: 0.62, even: 0.38 } });
        const ask = (taken: boolean) => {
            const enemies = topTeamComps(
                getTeamComps(taken ? [month.championData.plan] : []),
            );
            const rows = getMarginalizedSuggestions(
                month, month, singleTeamComp(new Map()), enemies, config, 3,
            );
            return adviseMe({
                mode: "pool",
                rows,
                theory: rows,
                pool: { champions: ["plan", "other", "even"], priority: ["other"] },
                known: false,
                rules: {
                    playerRole: 3,
                    bans: new Set(["plan"]),
                    objective: "solid",
                    favourite: () => false,
                },
            });
        };
        const result = fallbacks({
            ...base,
            gone: () => ask(false),
            taken: () => ask(true),
            counters: ["hard", "soft"],
        });
        expect(result.map((f) => [f.when, f.instead])).toEqual([
            ["gone", "other"],
            ["taken", "even"],
            ["countered", "other"],
        ]);
    });
    test("un même plan B ne prend qu'une ligne et garde les deux contres", () => {
        const result = fallbacks({
            ...base, taken: () => outcome("other"), counters: ["hard", "soft"],
        });
        expect(result).toHaveLength(3);
        expect(result[0]).toMatchObject({ when: "gone", alsoTaken: true });
        expect(result.slice(1).map((f) => f.championKey)).toEqual(["hard", "soft"]);
    });
    test("pas de prise annoncée quand le camp adverse est complet", () => {
        const result = fallbacks({ ...base, taken: () => undefined });
        expect(result.some((f) => f.when === "taken" || f.alsoTaken)).toBe(false);
    });
    test("les deux plans restent stables tant que chacun est encore autorisé", () => {
        const before = fallbacks({ ...base, taken: () => outcome("other") });
        const still = fallbacks({
            ...base, before, taken: () => outcome("even", ["other"]),
        });
        expect(still[0].alsoTaken).toBe(true);
        const changed = fallbacks({ ...base, before, taken: () => outcome("even") });
        expect(changed[1]).toMatchObject({ when: "taken", instead: "even" });
    });
    test("le plan reste s'il vaut encore le meilleur", () => {
        const [, met] = fallbacks({
            ...base,
            countered: () => outcome("other", ["plan"]),
        });
        expect(met).toMatchObject({ instead: "plan", holds: true });
    });
    test("le remplaçant ne change pas sans raison", () => {
        const before = fallbacks({ ...base, gone: () => outcome("even") });
        const still = fallbacks({
            ...base, before, gone: () => outcome("other", ["even"]),
        });
        expect(still[0].instead).toBe("even");
        const worse = fallbacks({ ...base, before, gone: () => outcome("other") });
        expect(worse[0].instead).toBe("other");
    });
    test("rien à dire quand rien n'est jouable ou que le rôle est inconnu", () => {
        const empty: Outcome = { keepable: new Set(), outside: false };
        expect(
            fallbacks({
                ...base, gone: () => empty, countered: () => undefined,
            }),
        ).toEqual([]);
    });
});

describe("plans B et plafond de la maîtrise", () => {
    /** Same uncertainty for all: three points apart is still a tie. */
    const scored = (championKey: string, winrate: number) => {
        const rating = winrateToRating(winrate);
        return {
            ...row(championKey, ratingToWinrate(rating)),
            draftResult: {
                totalRating: rating,
                ratingStdError: 20,
                winrate: ratingToWinrate(rating),
            },
            effects: [{ scenario: 0, weight: 1, rating, variance: 400 }],
        } as unknown as Suggestion;
    };
    const ask = (
        rows: Suggestion[],
        mode: "personal" | "pool" = "personal",
        favourites: string[] = [],
    ) =>
        adviseMe({
            mode,
            rows,
            theory: rows,
            pool: { champions: rows.map((r) => r.championKey), priority: favourites },
            known: true,
            stats: { edges: {}, practice: { "old:0": 900, "near:0": 10 } },
            rules: {
                bans: new Set(),
                playerRole: 0,
                favourite: () => false,
                objective: "familiar",
            },
        });
    const before = [
        {
            when: "gone" as const,
            championKey: "plan",
            instead: "old",
            holds: false,
            outside: false,
        },
    ];
    const told = (advice: ReturnType<typeof ask>, last = before) =>
        fallbacks({
            planned: "plan",
            counters: [],
            gone: () => advice,
            countered: () => undefined,
            before: last,
        })[0].instead;

    test("un ancien plan B au-delà du plafond n'est pas gardé", () => {
        expect(MASTERY_CAP).toBe(1.5);
        const advice = ask([scored("best", 0.52), scored("old", 0.5)]);
        expect(advice.tied.has("old:0")).toBe(true);
        expect(told(advice)).toBe("best");
    });
    test("sous le plafond, il est gardé", () => {
        const advice = ask([scored("best", 0.512), scored("old", 0.5)]);
        expect(told(advice)).toBe("old");
    });
    test("le plan contré ne tient pas non plus au-delà du plafond", () => {
        const rows = [scored("best", 0.52), scored("old", 0.5)];
        const [met] = fallbacks({
            planned: "old",
            counters: ["hard"],
            gone: () => ({ keepable: new Set(), outside: false }),
            countered: () => ask(rows),
        });
        expect(met).toMatchObject({ instead: "best", holds: false });
    });
    test("sans plafond en mode Mon pool, une égalité suffit", () => {
        const rows = [scored("best", 0.52), scored("old", 0.5)];
        expect(told(ask(rows, "pool"))).toBe("old");
    });
    test("un favori à égalité passe avant l'ancien plan B", () => {
        const rows = [scored("best", 0.51), scored("old", 0.505), scored("fav", 0.5)];
        expect(told(ask(rows, "personal", ["fav"]))).toBe("fav");
    });
    test("en mode Optimal, l'égalité seule décide", () => {
        const advice = recommend([scored("best", 0.52), scored("old", 0.5)], {
            bans: new Set(),
            playerRole: 0,
            favourite: () => false,
            objective: "solid",
            mastery: () => 0,
        });
        expect(advice.keepable.has("old")).toBe(true);
    });
});

describe("champions gardés", () => {
    test("jamais proposés au ban, mais toujours défendus", () => {
        const pool = [{ championKey: "plan", role: 0 as const, weight: 1 }];
        const ask = (options: object) =>
            suggestBans(data, data, new Map(), new Map(), config, {
                pool,
                ...options,
            });
        const value = (bans: ReturnType<typeof ask>) =>
            bans.find((b) => b.championKey === "hard")?.value;
        const usual = ask({});
        expect(value(usual)).toBeGreaterThan(0);
        // Garder le pick prévu ne le retire pas du calcul
        expect(value(ask({ keep: new Set(["plan"]) }))).toBe(value(usual)!);
        expect(value(ask({ keep: new Set(["hard"]) }))).toBeUndefined();
    });
});
