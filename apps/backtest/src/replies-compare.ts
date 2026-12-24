/**
 * Which reply model predicts the champions that do meet or play together?
 *
 *   bun run apps/backtest/src/replies-compare.ts <older 30 days> <newer 30 days>
 *
 * Everything a model uses comes from the older file; it is judged on the
 * games of the newer one. The two windows overlap when they are less than 30
 * days apart, which the output says.
 *
 * A lane pair does not say who picked first, so it is judged under "either
 * one, half of the time": P(i, j) = ½ p(i) q(j | i) + ½ p(j) q(i | j).
 * Figures are bits per game, the smaller the better.
 */
import type { AnalyzeDraftConfig } from "@draftgap/core/src/draft/analysis";
import {
    COUNTER_LEAN,
    type ReplyModel,
    roleReplies,
} from "@draftgap/core/src/draft/replies";
import { getStats } from "@draftgap/core/src/draft/utils";
import type { Dataset } from "@draftgap/core/src/models/dataset/Dataset";
import {
    displayNameByRole,
    ROLES,
    type Role,
} from "@draftgap/core/src/models/Role";

const config: AnalyzeDraftConfig = {
    ignoreChampionWinrates: false,
    riskLevel: "medium",
    minGames: 0,
};
const [olderPath, newerPath] = process.argv.slice(2);
if (!olderPath || !newerPath) throw new Error("Deux fichiers sont attendus");
const older = (await Bun.file(olderPath).json()) as Dataset;
const newer = (await Bun.file(newerPath).json()) as Dataset;
const keys = Object.keys(newer.championData).filter(
    (k) => older.championData[k],
);
const gap = (Date.parse(newer.date) - Date.parse(older.date)) / 86_400_000;
console.log(
    `Appris jusqu'au ${older.date.slice(0, 10)}, jugé jusqu'au ${newer.date.slice(0, 10)}. ` +
        `Jours communs aux deux fichiers : ${Math.max(0, 30 - gap).toFixed(0)} sur 30.\n`,
);

type Table = Map<string, Map<string, number>>;
const conditional = (
    role: Role,
    given: (key: string) => [Map<Role, string>, Map<Role, string>],
    model: ReplyModel,
): Table =>
    new Map(
        keys.map((key) => {
            const [ally, enemy] = given(key);
            return [
                key,
                new Map(
                    roleReplies(
                        older,
                        role,
                        ally,
                        enemy,
                        new Set([key]),
                        config,
                        model,
                    ).map((r) => [r.championKey, r.probability]),
                ),
            ];
        }),
    );
const popularity = (role: Role) =>
    new Map(
        roleReplies(older, role, new Map(), new Map(), new Set(), config).map(
            (r) => [r.championKey, r.probability],
        ),
    );

function loss(
    count: (i: string, j: string) => number,
    chance: (i: string, j: string) => number,
) {
    let games = 0;
    let bits = 0;
    let missed = 0;
    for (const i of keys)
        for (const j of keys) {
            const n = i === j ? 0 : count(i, j);
            if (!n) continue;
            const p = chance(i, j);
            if (!(p > 0)) {
                missed += n;
                continue;
            }
            games += n;
            bits -= n * Math.log2(p);
        }
    return { bits: bits / games, missed: missed / (games + missed) };
}

const laneLoss = (role: Role, counter: number, judged: Dataset) => {
    const p = popularity(role);
    const q = conditional(role, (k) => [new Map([[role, k]]), new Map()], {
        counter,
        pairing: false,
    });
    return loss(
        (i, j) => getStats(judged, i, role, "matchup", role, j).games,
        (i, j) =>
            0.5 * (p.get(i) ?? 0) * (q.get(i)!.get(j) ?? 0) +
            0.5 * (p.get(j) ?? 0) * (q.get(j)!.get(i) ?? 0),
    );
};

console.log("Contre-choix : bits gagnés par partie contre la popularité\n");
const GRID = [0.04, 0.07, 0.1, 0.12, 0.14, 0.17, 0.2, 0.25];
console.table(
    ROLES.map((role) => {
        const base = laneLoss(role, 0, newer).bits;
        const gains = GRID.map((lean) => ({
            lean,
            fit:
                laneLoss(role, 0, older).bits -
                laneLoss(role, lean / COUNTER_LEAN[role], older).bits,
            gain: base - laneLoss(role, lean / COUNTER_LEAN[role], newer).bits,
        }));
        const best = gains.reduce((a, b) => (b.fit > a.fit ? b : a));
        return {
            rôle: displayNameByRole[role],
            popularité: base.toFixed(3),
            "λ appris": best.lean,
            "gain jugé": best.gain.toFixed(4),
            "λ de l'app": COUNTER_LEAN[role],
            "gain de l'app": (base - laneLoss(role, 1, newer).bits).toFixed(4),
            "λ doublé": (base - laneLoss(role, 2, newer).bits).toFixed(4),
        };
    }),
);

console.log("\nTireur et support de la même équipe\n");
console.table(
    ([3, 4] as Role[]).map((role) => {
        const other = (7 - role) as Role;
        const p = popularity(other);
        const at = (pairing: boolean) => {
            const q = conditional(role, (k) => [new Map(), new Map([[other, k]])], {
                counter: 0,
                pairing,
            });
            return loss(
                (i, j) => getStats(newer, i, role, "duo", other, j).games,
                (i, j) => (p.get(j) ?? 0) * (q.get(j)!.get(i) ?? 0),
            );
        };
        const base = at(false);
        const paired = at(true);
        return {
            "pick prédit": displayNameByRole[role],
            popularité: base.bits.toFixed(3),
            "avec le partenaire": paired.bits.toFixed(3),
            gain: (base.bits - paired.bits).toFixed(4),
            "parties hors modèle": `${(paired.missed * 100).toFixed(3)} %`,
        };
    }),
);

/** Does what is said likely at 5 % happen 5 % of the time? */
console.log("\nCalibration : tireur adverse quand son support est connu\n");
const q = conditional(3, (k) => [new Map(), new Map([[4 as Role, k]])], {
    counter: 0,
});
const bins = [0, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 1].map((from) => ({
    from,
    said: 0,
    seen: 0,
    games: 0,
}));
for (const support of keys) {
    const total = keys.reduce(
        (s, k) => s + getStats(newer, support, 4, "duo", 3, k).games,
        0,
    );
    for (const [k, p] of q.get(support)!) {
        const bin = bins.findLast((b) => p >= b.from)!;
        bin.said += p * total;
        bin.seen += getStats(newer, support, 4, "duo", 3, k).games;
        bin.games += total;
    }
}
console.table(
    bins
        .filter((b) => b.games)
        .map((b, i) => ({
            "probabilité dite": `${b.from * 100} à ${(bins[i + 1]?.from ?? 1) * 100} %`,
            "dite, moyenne": `${((100 * b.said) / b.games).toFixed(2)} %`,
            observée: `${((100 * b.seen) / b.games).toFixed(2)} %`,
        })),
);
