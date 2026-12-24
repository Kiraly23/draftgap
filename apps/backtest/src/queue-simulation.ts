/**
 * Whether normal games help to choose a soloQ pick, on made-up players whose
 * real edges are known. How alike the two are for one player is the one thing
 * our data cannot tell, so it is an assumption: from the same edges in both
 * queues to unrelated ones.
 *
 *   bun run apps/backtest/src/queue-simulation.ts [players]
 *
 * All methods see the same players and drafts; differences are paired.
 */
import {
    fitPersonalEdges,
    PERSONAL_PRIORS,
} from "@draftgap/core/src/draft/personal-model";
import { Role } from "@draftgap/core/src/models/Role";
import { ratingToWinrate } from "@draftgap/core/src/rating/ratings";
import {
    DAY,
    difference,
    mean,
    normal,
    POINT,
    random,
    restart,
} from "./simulation";

const PLAYERS = Number(process.argv[2] ?? 1000);
const CHAMPIONS = 12;
const DRAFTS = 20;
/** The rest of the draft moves each pick by about this much, in points. */
const DRAFT_SPREAD = 1.5;
const DAYS = 365;
const SOLO = 420;
const NORMAL = 400;

type Game = {
    champion: number;
    queueId: number;
    playedAt: number;
    win: boolean;
};
type Method = (games: Game[], strengths: number[], now: number) => number[];

const fitted =
    (choose: (games: Game[]) => Game[]): Method =>
    (games, strengths, now) => {
        const edges = fitPersonalEdges(
            choose(games).map((g) => ({
                ...g,
                championKey: String(g.champion),
                role: Role.Bottom,
            })),
            (key) => strengths[Number(key)],
            now,
        );
        return strengths.map(
            (_, c) => edges[`${c}:${Role.Bottom}`]?.rating ?? 0,
        );
    };
const isSolo = (g: Game) => g.queueId === SOLO;
/** A lighter game is an older one: that is all the model knows of weights. */
const weighing = (weight: number) =>
    fitted((games) =>
        games.map((g) =>
            isSolo(g)
                ? g
                : {
                      ...g,
                      playedAt:
                          g.playedAt +
                          Math.log2(weight) * PERSONAL_PRIORS.halfLife * DAY,
                  },
        ),
    );

const PER_RATING = Math.LN10 / 400;
/**
 * The app's model plus what differs from one queue to the other: an edge is
 * a shared part and one of its own in each queue, `alike` being how much of
 * its variance is shared. With 1 it is the app's model.
 */
const twoLevels =
    (alike: number): Method =>
    (games, strengths, now) => {
        const queues = [SOLO, NORMAL];
        const { level, role, edge, halfLife } = PERSONAL_PRIORS;
        const variance = [
            ...queues.map(() => level ** 2 + role ** 2),
            ...strengths.map(() => edge ** 2 * alike),
            ...queues.flatMap(() =>
                strengths.map(() => Math.max(1e-6, edge ** 2 * (1 - alike))),
            ),
        ].map((v) => v * 0.04 ** 2);
        const cells = queues.flatMap((queueId, q) =>
            strengths.map((s, c) => {
                let count = 0;
                let wins = 0;
                for (const g of games) {
                    if (g.queueId !== queueId || g.champion !== c) continue;
                    const w = 2 ** (-(now - g.playedAt) / DAY / halfLife);
                    count += w;
                    if (g.win) wins += w;
                }
                const at = [q, 2 + c, 2 + CHAMPIONS * (1 + q) + c];
                return { at, offset: s * PER_RATING, count, wins };
            }),
        );
        const n = variance.length;
        const x = new Float64Array(n);
        for (let step = 0; step < 12; step++) {
            const a = variance.map((v, i) => {
                const row = new Float64Array(n + 1);
                row[i] = 1 / v;
                row[n] = -x[i] / v;
                return row;
            });
            for (const { at, offset, count, wins } of cells) {
                if (!count) continue;
                const p =
                    1 /
                    (1 + Math.exp(-offset - at.reduce((t, i) => t + x[i], 0)));
                for (const i of at) {
                    a[i][n] += wins - count * p;
                    for (const j of at) a[i][j] += count * p * (1 - p);
                }
            }
            let largest = 0;
            // Positive definite: no pivoting needed
            for (let i = 0; i < n; i++)
                for (let k = i + 1; k < n; k++) {
                    const f = a[k][i] / a[i][i];
                    if (f) for (let j = i; j <= n; j++) a[k][j] -= f * a[i][j];
                }
            const move = new Float64Array(n);
            for (let i = n - 1; i >= 0; i--) {
                let sum = a[i][n];
                for (let j = i + 1; j < n; j++) sum -= a[i][j] * move[j];
                move[i] = sum / a[i][i];
                x[i] += move[i];
                largest = Math.max(largest, Math.abs(move[i]));
            }
            if (largest < 1e-7) break;
        }
        return strengths.map(
            (_, c) => (x[2 + c] + x[2 + CHAMPIONS + c]) / PER_RATING,
        );
    };

const REFERENCE = "soloQ seule";
const METHODS: Record<string, Method> = {
    [REFERENCE]: fitted((games) => games.filter(isSolo)),
    "normales = soloQ": fitted((games) => games),
    "normales à 1/2": weighing(1 / 2),
    "normales à 1/4": weighing(1 / 4),
    "normales si < 100 soloQ": fitted((games) =>
        games.filter(isSolo).length < 100 ? games : games.filter(isSolo),
    ),
    "2 niveaux, 80 % commun": twoLevels(0.8),
    "2 niveaux, 50 % commun": twoLevels(0.5),
};

/** Both queues have the same spread of edges, correlated by `alike`. */
function player(solo: number, normals: number, spread: number, alike: number) {
    const strengths = Array.from(
        { length: CHAMPIONS },
        () => normal() * 2 * POINT,
    );
    const edges = strengths.map(() => normal() * spread * POINT);
    const inNormals = edges.map(
        (e) =>
            alike * e + Math.sqrt(1 - alike ** 2) * normal() * spread * POINT,
    );
    const play = (
        count: number,
        queueId: number,
        real: number[],
        flat: number,
    ) => {
        const level = normal() * 2.5 * POINT;
        // The same mains, less exclusively in normals
        const shares = strengths.map((_, i) =>
            i < CHAMPIONS - 3 ? (i + 1) ** -flat : 0,
        );
        const total = shares.reduce((a, b) => a + b, 0);
        return Array.from({ length: count }, (_, i): Game => {
            let left = random() * total;
            const champion = Math.max(
                0,
                shares.findIndex((s) => (left -= s) < 0),
            );
            return {
                champion,
                queueId,
                playedAt: ((i + 1) / count) * DAYS * DAY,
                win:
                    random() <
                    ratingToWinrate(
                        level + strengths[champion] + real[champion],
                    ),
            };
        });
    };
    return {
        strengths,
        edges,
        games: [
            ...play(solo, SOLO, edges, 1),
            ...play(normals, NORMAL, inNormals, 0.5),
        ],
    };
}

/** Winrate points lost per soloQ pick, by method and player. */
function measure(solo: number, normals: number, spread: number, alike: number) {
    const losses = Object.fromEntries(
        Object.keys(METHODS).map((name) => [name, [] as number[]]),
    );
    restart();
    for (let i = 0; i < PLAYERS; i++) {
        const p = player(solo, normals, spread, alike);
        const drafts = Array.from({ length: DRAFTS }, () =>
            p.strengths.map((s) => s + normal() * DRAFT_SPREAD * POINT),
        );
        for (const [name, method] of Object.entries(METHODS)) {
            const guess = method(p.games, p.strengths, DAYS * DAY);
            let loss = 0;
            for (const base of drafts) {
                const seen = base.map((b, c) => b + guess[c]);
                const real = base.map((b, c) => b + p.edges[c]);
                loss +=
                    Math.max(...real) - real[seen.indexOf(Math.max(...seen))];
            }
            losses[name].push(loss / POINT / DRAFTS);
        }
    }
    return losses;
}

const signedNames = Object.keys(METHODS).filter((name) => name !== REFERENCE);
function compare(spread: number, mixes: number[][], likeness: number[]) {
    console.log(
        `\nÉcarts réels de ${spread} points. Points de victoire perdus par choix en soloQ,\nméthode moins « ${REFERENCE} », à 95 % (négatif : mieux)\n`,
    );
    console.table(
        mixes.flatMap(([solo, normals]) =>
            likeness.map((alike) => {
                const losses = measure(solo, normals, spread, alike);
                return {
                    soloQ: solo,
                    normales: normals,
                    ressemblance: alike,
                    [REFERENCE]: mean(losses[REFERENCE]).toFixed(2),
                    ...Object.fromEntries(
                        signedNames.map((name) => [
                            name,
                            difference(losses[name], losses[REFERENCE]),
                        ]),
                    ),
                };
            }),
        ),
    );
}

// The two-level model with everything shared must be the app's
restart();
const check = player(100, 100, 3, 0.8);
const now = DAYS * DAY;
const app = METHODS["normales = soloQ"](check.games, check.strengths, now);
const same = twoLevels(1)(check.games, check.strengths, now);
const gap = Math.max(...app.map((v, c) => Math.abs(v - same[c]))) / POINT;
if (gap > 0.01) throw new Error(`the two models disagree by ${gap} points`);

console.log(`${PLAYERS} joueurs inventés, ${DRAFTS} drafts chacun`);
compare(
    3,
    [
        [0, 40],
        [0, 150],
        [20, 150],
        [100, 150],
        [300, 300],
    ],
    [1, 0.8, 0.5, 0],
);
compare(
    0,
    [
        [0, 40],
        [0, 150],
        [100, 150],
    ],
    [1],
);
compare(
    5,
    [
        [0, 40],
        [20, 150],
        [300, 300],
    ],
    [0.8, 0],
);
