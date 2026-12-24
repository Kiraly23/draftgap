/**
 * How far below the best estimate may the champion you know best be, and
 * still be advised?
 *
 *   bun run apps/backtest/src/mastery-cap-simulation.ts <30 days> [players]
 *
 * The drafts, the scores and their errors are the app's own, on the real
 * dataset. The players are made up: what a champion is really worth to them is
 * its score, moved by the error the app itself admits, plus their real edge on
 * it, minus what being new to it costs. That last cost is what mastery is there
 * to avoid, and nothing here can measure it: it is tried at several values.
 */
import type { AnalyzeDraftConfig } from "@draftgap/core/src/draft/analysis";
import {
    fitPersonalEdges,
    type PersonalGame,
} from "@draftgap/core/src/draft/personal-model";
import {
    personalStatsKey,
    type PersonalStats,
} from "@draftgap/core/src/draft/personal-stats";
import { recommend } from "@draftgap/core/src/draft/recommendation";
import {
    getSuggestions,
    type Suggestion,
} from "@draftgap/core/src/draft/suggestions";
import { getStats } from "@draftgap/core/src/draft/utils";
import type { Dataset } from "@draftgap/core/src/models/dataset/Dataset";
import { Role, ROLES } from "@draftgap/core/src/models/Role";
import {
    ratingToWinrate,
    winrateToRating,
} from "@draftgap/core/src/rating/ratings";
import {
    DAY,
    difference,
    mean,
    normal,
    POINT,
    random,
    restart,
} from "./simulation";

const [path, count] = process.argv.slice(2);
if (!path) throw new Error("Un fichier de 30 jours est attendu");
const data = (await Bun.file(path).json()) as Dataset;
const PLAYERS = Number(count ?? 150);
const DRAFTS = 8;
const CAPS = [0, 0.5, 1, 1.5, 2, 3, Infinity];
const APP = 1;
/** Points a champion never played costs, halved after ten games on it. */
const COSTS = [0, 2, 4, 8];
const role = Role.Bottom;
const config: AnalyzeDraftConfig = {
    ignoreChampionWinrates: false,
    riskLevel: "medium",
    minGames: 1000,
    pickrateHalf: 0.02,
    playerRole: role,
};
const keys = Object.keys(data.championData);

function draw(r: Role, taken: Set<string>) {
    const open = keys.filter((k) => !taken.has(k));
    let left =
        random() * open.reduce((s, k) => s + getStats(data, k, r).games, 0);
    const key =
        open.find((k) => (left -= getStats(data, k, r).games) < 0) ?? open[0];
    taken.add(key);
    return key;
}

const KINDS = {
    // Two champions make most of the games
    spécialiste: { champions: 5, decay: 1.6, level: 1 },
    polyvalent: { champions: 14, decay: 0.15, level: 0 },
    débutant: { champions: 8, decay: 0.4, level: -3 },
};
type Kind = keyof typeof KINDS;

const strength = (key: string) => {
    const s = getStats(data, key, role);
    return s.games ? winrateToRating(s.wins / s.games) : 0;
};

function player(kind: Kind, games: number, cost: number) {
    const { champions, decay, level } = KINDS[kind];
    const taken = new Set<string>();
    const mine = Array.from({ length: champions }, () => draw(role, taken));
    const shares = mine.map((_, i) => Math.exp(-decay * i));
    const total = shares.reduce((a, b) => a + b, 0);
    const edges = new Map(keys.map((k) => [k, normal() * 3 * POINT]));
    const base = (level + normal() * 2) * POINT;
    const played = new Map<string, number>();
    const isNew = (key: string) =>
        (cost * POINT) / (1 + (played.get(key) ?? 0) / 10);
    const history: PersonalGame[] = [];
    for (let i = 0; i < games; i++) {
        let left = random() * total;
        const key = mine[Math.max(0, shares.findIndex((s) => (left -= s) < 0))];
        const chance = ratingToWinrate(
            base + strength(key) + edges.get(key)! - isNew(key),
        );
        history.push({
            championKey: key,
            role,
            queueId: 420,
            playedAt: (i / games) * 365 * DAY,
            win: random() < chance,
        });
        played.set(key, (played.get(key) ?? 0) + 1);
    }
    const stats: PersonalStats = {
        edges: fitPersonalEdges(history, strength, 365 * DAY),
        practice: Object.fromEntries(
            [...played].map(([k, n]) => [personalStatsKey(k, role), n * 1000]),
        ),
    };
    return { stats, real: (key: string) => edges.get(key)! - isNew(key) };
}

function advise(rows: Suggestion[], stats: PersonalStats, masteryCap: number) {
    return recommend(rows, {
        bans: new Set(),
        playerRole: role,
        objective: "familiar",
        favourite: () => false,
        mastery: (k) => stats.practice[personalStatsKey(k, role)] ?? 0,
        masteryCap,
    }).pick!;
}

type Result = {
    loss: number[];
    big: number[];
    moved: number[];
    given: number[];
};
function measure(kind: Kind, games: number, cost: number) {
    const results: Result[] = CAPS.map(() => ({
        loss: [],
        big: [],
        moved: [],
        given: [],
    }));
    restart();
    for (let p = 0; p < PLAYERS; p++) {
        const { stats, real } = player(kind, games, cost);
        const sums = CAPS.map(() => ({ loss: 0, big: 0, moved: 0, given: 0 }));
        for (let d = 0; d < DRAFTS; d++) {
            const taken = new Set<string>();
            const ally = new Map<Role, string>();
            const enemy = new Map<Role, string>();
            const known = 1 + Math.floor(random() * 4);
            const order = [...ROLES].sort(() => random() - 0.5);
            for (const r of ROLES) if (r !== role) ally.set(r, draw(r, taken));
            for (const r of order.slice(0, known)) enemy.set(r, draw(r, taken));
            const rows = getSuggestions(data, data, ally, enemy, {
                ...config,
                personalStats: stats,
            });
            const theory = new Map(
                getSuggestions(data, data, ally, enemy, config).map((s) => [
                    s.championKey,
                    s,
                ]),
            );
            const truth = new Map(
                rows.map((s) => {
                    const t = theory.get(s.championKey) ?? s;
                    const own = Math.sqrt(t.effects![0].variance);
                    return [
                        s.championKey,
                        ratingToWinrate(
                            t.draftResult.totalRating +
                                normal() * own +
                                real(s.championKey),
                        ) * 100,
                    ];
                }),
            );
            const top = Math.max(...truth.values());
            // The next day's figures: the same draft, scores a little moved
            const later = rows.map((s) => {
                const shift = normal() * 0.3 * POINT;
                const totalRating = s.draftResult.totalRating + shift;
                return {
                    ...s,
                    effects: s.effects!.map((e) => ({
                        ...e,
                        rating: e.rating + shift,
                    })),
                    draftResult: {
                        ...s.draftResult,
                        totalRating,
                        winrate: ratingToWinrate(totalRating),
                    },
                };
            });
            const best = Math.max(...rows.map((s) => s.draftResult.winrate));
            CAPS.forEach((cap, i) => {
                const pick = advise(rows, stats, cap).suggestion;
                const lost = top - truth.get(pick.championKey)!;
                sums[i].loss += lost / DRAFTS;
                sums[i].big += (lost > 8 ? 100 : 0) / DRAFTS;
                sums[i].given +=
                    ((best - pick.draftResult.winrate) * 100) / DRAFTS;
                sums[i].moved +=
                    (advise(later, stats, cap).suggestion.championKey !==
                    pick.championKey
                        ? 100
                        : 0) / DRAFTS;
            });
        }
        sums.forEach((s, i) => {
            for (const k of ["loss", "big", "moved", "given"] as const)
                results[i][k].push(s[k]);
        });
    }
    return results;
}

const name = (cap: number) => (cap === Infinity ? "aucun" : `${cap} pt`);
const only = process.env.KIND as Kind | undefined;
console.log(
    `${PLAYERS} joueurs inventés par ligne, ${DRAFTS} drafts chacun, tireur.\n` +
        "Perte : points de victoire sous le meilleur choix réel (que personne ne connaît d'avance).\n",
);
const all: { cost: number; results: Result[] }[] = [];
for (const kind of (only ? [only] : Object.keys(KINDS)) as Kind[]) {
    const rows = [30, 150, 500].flatMap((games) =>
        COSTS.map((cost) => {
            const results = measure(kind, games, cost);
            all.push({ cost, results });
            return { games, cost, results };
        }),
    );
    console.log(`\n${kind} : perte moyenne par plafond, en points\n`);
    console.table(
        rows.map(({ games, cost, results }) => ({
            parties: games,
            "coût d'un champion inconnu": cost,
            ...Object.fromEntries(
                results.map((r, i) => [name(CAPS[i]), mean(r.loss).toFixed(2)]),
            ),
            [`${APP} pt contre aucun`]: difference(
                results[CAPS.indexOf(APP)].loss,
                results.at(-1)!.loss,
            ),
        })),
    );
}
console.log("\nTous profils et volumes réunis\n");
for (const [title, key] of [
    ["Perte moyenne, en points", "loss"],
    ["Conseils à plus de 8 points du meilleur, en %", "big"],
    ["Conseils qui changent quand les scores bougent de 0,3 point, en %", "moved"],
    ["Score estimé cédé à la maîtrise, en points", "given"],
] as const) {
    console.log(title);
    console.table(
        COSTS.map((cost) => ({
            "coût d'un champion inconnu": cost,
            ...Object.fromEntries(
                CAPS.map((cap, i) => [
                    name(cap),
                    mean(
                        all
                            .filter((a) => a.cost === cost)
                            .flatMap((a) => a.results[i][key]),
                    ).toFixed(2),
                ]),
            ),
        })),
    );
}
