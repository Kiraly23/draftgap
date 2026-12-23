/**
 * What the personal edges are worth, on made-up players whose real edges are
 * known: the datasets hold no player, so nothing real can be measured.
 *
 *   bun run apps/backtest/src/personal-simulation.ts [players]
 *
 * Every method of a table sees the same players and the same drafts, so they
 * are compared player by player: the intervals are those of the differences.
 */
import {
    fitPersonalEdges,
    PERSONAL_PRIORS,
    type PersonalGame,
} from "@draftgap/core/src/draft/personal-model";
import { Role } from "@draftgap/core/src/models/Role";
import {
    ratingToWinrate,
    winrateToRating,
} from "@draftgap/core/src/rating/ratings";

const DAY = 24 * 3600 * 1000;
/** Rating of one winrate point near 50 %. */
const POINT = winrateToRating(0.51);
const CHAMPIONS = 12;
/** The rest of the draft moves each pick by about this much, in points. */
const DRAFT_SPREAD = 1.5;

type Games = { champion: number; at: number; win: boolean }[];
type Method = (games: Games, strengths: number[], now: number) => number[];

let seed = 1;
/** mulberry32: consecutive draws show no pattern, unlike a congruential one. */
const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
};
const normal = () =>
    Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());

/** The bonus the app gave until 3.16: your winrate against your overall one. */
const previous: Method = (games, strengths) => {
    const wins = games.filter((g) => g.win).length;
    if (!wins || wins === games.length) return strengths.map(() => 0);
    const base = wins / games.length;
    return strengths.map((_, champion) => {
        const mine = games.filter((g) => g.champion === champion);
        const won = mine.filter((g) => g.win).length;
        return (
            winrateToRating((won + 30 * base) / (mine.length + 30)) -
            winrateToRating(base)
        );
    });
};
const none: Method = (_, strengths) => strengths.map(() => 0);
const joint =
    (priors: Partial<typeof PERSONAL_PRIORS>): Method =>
    (games, strengths, now) => {
        const edges = fitPersonalEdges(
            games.map((g): PersonalGame => ({
                championKey: String(g.champion),
                role: Role.Bottom,
                queueId: 420,
                playedAt: g.at,
                win: g.win,
            })),
            (key) => strengths[Number(key)],
            now,
            { ...PERSONAL_PRIORS, ...priors },
        );
        return strengths.map(
            (_, c) => edges[`${c}:${Role.Bottom}`]?.rating ?? 0,
        );
    };

/**
 * How real edges differ between champions: the one thing nothing here can
 * tell. The app supposes a normal of 3 points.
 */
type Spread = { name: string; draw: () => number; mean?: number };
const normalSpread = (points: number): Spread => ({
    name: `${points} pt${points > 1 ? "s" : ""}`,
    draw: () => normal() * points,
});
const SPREADS: Spread[] = [
    ...[0, 1, 2, 3, 5].map(normalSpread),
    // Most champions alike, one in five very good or very bad: 3 points too
    {
        name: "1 pt, 1 sur 5 à 6 pts",
        draw: () => normal() * (random() < 0.2 ? 6.4 : 1),
    },
    // Never better than expected, sometimes much worse
    {
        name: "défauts seuls, 3 pts",
        draw: () => -Math.abs(normal()) * 5,
        mean: -5 * Math.sqrt(2 / Math.PI),
    },
];

/** A player over `days`; edges forget their past in about `memory` days. */
function player(count: number, spread: Spread, days: number, memory: number) {
    const strengths = Array.from(
        { length: CHAMPIONS },
        () => normal() * 2 * POINT,
    );
    const edges = strengths.map(() => spread.draw() * POINT);
    const level = normal() * 2.5 * POINT;
    // A few mains, and three champions never played
    const shares = strengths.map((_, i) =>
        i < CHAMPIONS - 3 ? 1 / (i + 1) : 0,
    );
    const total = shares.reduce((a, b) => a + b, 0);
    const center = (spread.mean ?? 0) * POINT;
    const kept = Math.exp(-days / count / memory);
    const games: Games = [];
    for (let i = 1; i <= count; i++) {
        if (kept < 1)
            for (let c = 0; c < CHAMPIONS; c++)
                edges[c] =
                    center +
                    (edges[c] - center) * kept +
                    Math.sqrt(1 - kept ** 2) * (spread.draw() * POINT - center);
        let left = random() * total;
        const champion = Math.max(
            0,
            shares.findIndex((s) => (left -= s) < 0),
        );
        games.push({
            champion,
            at: (i / count) * days * DAY,
            win:
                random() <
                ratingToWinrate(level + strengths[champion] + edges[champion]),
        });
    }
    return { strengths, edges, games, now: days * DAY };
}

type World = { games: number; spread: Spread; days: number; memory: number };
/** Drafts each player is asked about. */
const DRAFTS = 20;

/** By method, for each player: squared error, and points lost per pick. */
function measure(
    methods: Record<string, Method>,
    world: World,
    players: number,
) {
    const names = Object.keys(methods);
    const results = Object.fromEntries(
        names.map((name) => [
            name,
            { error: [] as number[], loss: [] as number[] },
        ]),
    );
    seed = 1;
    for (let i = 0; i < players; i++) {
        const p = player(world.games, world.spread, world.days, world.memory);
        const drafts = Array.from({ length: DRAFTS }, () =>
            p.strengths.map((s) => s + normal() * DRAFT_SPREAD * POINT),
        );
        for (const name of names) {
            const guess = methods[name](p.games, p.strengths, p.now);
            results[name].error.push(
                guess.reduce(
                    (s, g, c) => s + ((g - p.edges[c]) / POINT) ** 2,
                    0,
                ) / CHAMPIONS,
            );
            let loss = 0;
            for (const base of drafts) {
                const seen = base.map((b, c) => b + guess[c]);
                const real = base.map((b, c) => b + p.edges[c]);
                const pick = seen.indexOf(Math.max(...seen));
                loss += (Math.max(...real) - real[pick]) / POINT / DRAFTS;
            }
            results[name].loss.push(loss);
        }
    }
    return results;
}

const mean = (values: number[]) =>
    values.reduce((a, b) => a + b, 0) / values.length;
/** Mean difference between two methods on the same players, at 95 %. */
function difference(a: number[], b: number[]) {
    const gaps = a.map((x, i) => x - b[i]);
    const center = mean(gaps);
    const variance = mean(gaps.map((g) => (g - center) ** 2));
    const margin = 1.96 * Math.sqrt(variance / (gaps.length - 1));
    const sign =
        center - margin > 0 ? "pire" : center + margin < 0 ? "mieux" : "=";
    return `${center >= 0 ? "+" : ""}${center.toFixed(2)} ± ${margin.toFixed(2)} ${sign}`;
}
const PLAYERS = Number(process.argv[2] ?? 1000);
const PRODUCTION = "app";
const app = joint({});

function compareMethods(title: string, memory: number) {
    const methods = {
        "sans bonus": none,
        "ancien bonus": previous,
        [PRODUCTION]: app,
        "sans oubli": joint({ halfLife: Infinity }),
    };
    const rows = SPREADS.flatMap((spread) =>
        [40, 150, 500].map((games) => ({
            spread,
            games,
            results: measure(
                methods,
                { games, spread, days: 365, memory },
                PLAYERS,
            ),
        })),
    );
    console.log(
        `\n${title}\nErreur sur l'écart / victoire perdue par choix, en points\n`,
    );
    console.table(
        rows.map(({ spread, games, results }) => ({
            "écart réel": spread.name,
            parties: games,
            ...Object.fromEntries(
                Object.entries(results).map(([name, r]) => [
                    name,
                    `${Math.sqrt(mean(r.error)).toFixed(2)} / ${mean(r.loss).toFixed(2)}`,
                ]),
            ),
        })),
    );
    console.log(
        "\nVictoire perdue par choix : app moins l'autre, à 95 % (négatif : l'app fait mieux)\n",
    );
    console.table(
        rows.map(({ spread, games, results }) => ({
            "écart réel": spread.name,
            parties: games,
            ...Object.fromEntries(
                Object.keys(methods)
                    .filter((name) => name !== PRODUCTION)
                    .map((name) => [
                        `contre ${name}`,
                        difference(
                            results[PRODUCTION].loss,
                            results[name].loss,
                        ),
                    ]),
            ),
        })),
    );
}

console.log(
    `${PLAYERS} joueurs, ${DRAFTS} drafts chacun. Réglages de l'app : ${JSON.stringify(PERSONAL_PRIORS)}`,
);
compareMethods("Un an de parties, forme stable", Infinity);
compareMethods("Un an de parties, forme qui change en six mois", 180);

console.log(
    "\nHypothèse de l'app sur l'écart (demi-vie 180 j), 150 parties : app moins l'autre\n",
);
console.table(
    SPREADS.map((spread) => {
        const results = measure(
            {
                [PRODUCTION]: app,
                "2 pts": joint({ edge: 2 }),
                "5 pts": joint({ edge: 5 }),
            },
            { games: 150, spread, days: 365, memory: Infinity },
            PLAYERS,
        );
        return {
            "écart réel": spread.name,
            "contre 2 pts": difference(
                results[PRODUCTION].loss,
                results["2 pts"].loss,
            ),
            "contre 5 pts": difference(
                results[PRODUCTION].loss,
                results["5 pts"].loss,
            ),
        };
    }),
);
console.log("\nDemi-vie, 600 parties sur un an : app (180 j) moins l'autre\n");
console.table(
    [60, 180, 365, Infinity].map((memory) => {
        const lives = [30, 90, 365, Infinity];
        const results = measure(
            {
                [PRODUCTION]: app,
                ...Object.fromEntries(
                    lives.map((halfLife) => [
                        `${halfLife} j`,
                        joint({ halfLife }),
                    ]),
                ),
            },
            { games: 600, spread: normalSpread(3), days: 365, memory },
            PLAYERS,
        );
        return {
            "forme (jours)": memory,
            ...Object.fromEntries(
                lives.map((life) => [
                    `contre ${life} j`,
                    difference(
                        results[PRODUCTION].loss,
                        results[`${life} j`].loss,
                    ),
                ]),
            ),
        };
    }),
);

type Block = [
    champion: string,
    games: number,
    wins: number,
    daysAgo?: number,
    role?: Role,
];
const scenarios: [string, Record<string, number>, Block[], string][] = [
    [
        "54 % chez tous, 54 % chez toi, 100 parties",
        { a: 0.54 },
        [
            ["a", 100, 54],
            ["x", 300, 148],
        ],
        "a:3",
    ],
    [
        "48 % chez tous, 58 % chez toi, 200 parties",
        { a: 0.48 },
        [
            ["a", 200, 116],
            ["x", 300, 150],
        ],
        "a:3",
    ],
    [
        "70 % sur 10 parties",
        {},
        [
            ["a", 10, 7],
            ["x", 300, 150],
        ],
        "a:3",
    ],
    [
        "400 parties à 54 % il y a un an, puis 40 à 40 %",
        {},
        [
            ["a", 400, 216, 365],
            ["a", 40, 16, 5],
            ["x", 300, 150, 60],
        ],
        "a:3",
    ],
    ["Jamais joué", {}, [["x", 300, 150]], "a:3"],
    [
        "60 % en bas (100), lu au milieu",
        {},
        [
            ["a", 100, 60],
            ["x", 300, 150],
        ],
        "a:2",
    ],
    [
        "60 % en bas (100) et 42 % au milieu (100) : bas",
        {},
        [
            ["a", 100, 60],
            ["a", 100, 42, 0, 2],
            ["x", 300, 150],
        ],
        "a:3",
    ],
    [
        "60 % en bas (100) et 42 % au milieu (100) : milieu",
        {},
        [
            ["a", 100, 60],
            ["a", 100, 42, 0, 2],
            ["x", 300, 150],
        ],
        "a:2",
    ],
];
console.log("\nScénarios, bonus en points de victoire\n");
console.table(
    scenarios.map(([name, winrates, blocks, key]) => {
        const now = 1000 * DAY;
        const games = blocks.flatMap(
            ([championKey, count, wins, ago = 0, role = 3]) =>
                Array.from({ length: count }, (_, i): PersonalGame => ({
                    championKey,
                    role,
                    queueId: 420,
                    playedAt: now - ago * DAY,
                    win: i < wins,
                })),
        );
        const edge = fitPersonalEdges(
            games,
            (k) => winrateToRating(winrates[k] ?? 0.5),
            now,
        )[key];
        const base = games.filter((g) => g.win).length / games.length;
        const mine = games.filter((g) => `${g.championKey}:${g.role}` === key);
        const won = mine.filter((g) => g.win).length;
        const inPoints = (rating: number) =>
            ((ratingToWinrate(rating) - 0.5) * 100).toFixed(1);
        return {
            scénario: name,
            avant: inPoints(
                winrateToRating((won + 30 * base) / (mine.length + 30)) -
                    winrateToRating(base),
            ),
            après: edge ? inPoints(edge.rating) : "0.0",
            "marge ±": edge ? inPoints(edge.ratingStdError) : "-",
            fiabilité: edge ? `${Math.round(edge.reliability * 100)} %` : "0 %",
        };
    }),
);
