/**
 * What the personal edges are worth, on made-up players whose real edges are
 * known: the datasets hold no player, so nothing real can be measured.
 *
 *   bun run apps/backtest/src/personal-simulation.ts
 */
import {
    fitPersonalEdges,
    PERSONAL_PRIORS,
    type PersonalGame,
} from "@draftgap/core/src/draft/personal-model";
import { Role } from "@draftgap/core/src/models/Role";
import { ratingToWinrate, winrateToRating } from "@draftgap/core/src/rating/ratings";

const DAY = 24 * 3600 * 1000;
/** Rating of one winrate point near 50 %. */
const POINT = winrateToRating(0.51);
const CHAMPIONS = 12;
/** The rest of the draft moves each pick by about this much, in points. */
const DRAFT_SPREAD = 1.5;

type Games = { champion: number; at: number; win: boolean }[];
type Method = (games: Games, strengths: number[], now: number) => number[];

let seed = 1;
const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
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
        return strengths.map((_, c) => edges[`${c}:${Role.Bottom}`]?.rating ?? 0);
    };

/** A player over `days`; edges forget their past in about `memory` days. */
function player(count: number, spread: number, days: number, memory: number) {
    const strengths = Array.from({ length: CHAMPIONS }, () => normal() * 2 * POINT);
    const edges = strengths.map(() => normal() * spread * POINT);
    const level = normal() * 2.5 * POINT;
    // A few mains, and three champions never played
    const shares = strengths.map((_, i) => (i < CHAMPIONS - 3 ? 1 / (i + 1) : 0));
    const total = shares.reduce((a, b) => a + b, 0);
    const kept = Math.exp(-days / count / memory);
    const games: Games = [];
    for (let i = 1; i <= count; i++) {
        if (kept < 1)
            for (let c = 0; c < CHAMPIONS; c++)
                edges[c] =
                    edges[c] * kept +
                    Math.sqrt(1 - kept ** 2) * normal() * spread * POINT;
        let left = random() * total;
        const champion = Math.max(0, shares.findIndex((s) => (left -= s) < 0));
        games.push({
            champion,
            at: (i / count) * days * DAY,
            win: random() < ratingToWinrate(level + strengths[champion] + edges[champion]),
        });
    }
    return { strengths, edges, games, now: days * DAY };
}

/** Error on the edges, and winrate lost per pick to a perfect knowledge. */
function measure(
    methods: Record<string, Method>,
    world: { games: number; spread: number; days: number; memory: number },
    players: number,
) {
    const totals = Object.keys(methods).map((name) => ({ name, error: 0, loss: 0 }));
    seed = 1;
    for (let i = 0; i < players; i++) {
        const p = player(world.games, world.spread, world.days, world.memory);
        const base = p.strengths.map((s) => s + normal() * DRAFT_SPREAD * POINT);
        const real = base.map((b, c) => b + p.edges[c]);
        for (const total of totals) {
            const guess = methods[total.name](p.games, p.strengths, p.now);
            const seen = base.map((b, c) => b + guess[c]);
            const pick = seen.indexOf(Math.max(...seen));
            total.loss += (Math.max(...real) - real[pick]) / POINT / players;
            total.error +=
                guess.reduce((s, g, c) => s + ((g - p.edges[c]) / POINT) ** 2, 0) /
                CHAMPIONS /
                players;
        }
    }
    return Object.fromEntries(
        totals.map((t) => [
            t.name,
            `${Math.sqrt(t.error).toFixed(2)} / ${t.loss.toFixed(2)}`,
        ]),
    );
}

const PLAYERS = Number(process.argv[2] ?? 1000);
console.log("Erreur sur l'écart / victoire perdue par choix, en points\n");
console.table(
    [0, 2, 3, 5].flatMap((spread) =>
        [40, 150, 500].map((games) => ({
            "écart réel": spread,
            parties: games,
            ...measure(
                {
                    "sans bonus": none,
                    "ancien bonus": previous,
                    "nouveau (2)": joint({ edge: 2, halfLife: Infinity }),
                    "nouveau (3)": joint({ halfLife: Infinity }),
                    "nouveau (5)": joint({ edge: 5, halfLife: Infinity }),
                },
                { games, spread, days: 180, memory: Infinity },
                PLAYERS,
            ),
        })),
    ),
);
console.log("\nDemi-vie des parties, quand la forme change plus ou moins vite\n");
console.table(
    [60, 180, 365, Infinity].map((memory) => ({
        "forme (jours)": memory,
        ...measure(
            Object.fromEntries(
                [30, 90, 180, 365, Infinity].map((halfLife) => [
                    `${halfLife} j`,
                    joint({ halfLife }),
                ]),
            ),
            { games: 600, spread: 3, days: 365, memory },
            PLAYERS / 2,
        ),
    })),
);

type Block = [champion: string, games: number, wins: number, daysAgo?: number, role?: Role];
const scenarios: [string, Record<string, number>, Block[], string][] = [
    ["54 % chez tous, 54 % chez toi, 100 parties", { a: 0.54 }, [["a", 100, 54], ["x", 300, 148]], "a:3"],
    ["48 % chez tous, 58 % chez toi, 200 parties", { a: 0.48 }, [["a", 200, 116], ["x", 300, 150]], "a:3"],
    ["70 % sur 10 parties", {}, [["a", 10, 7], ["x", 300, 150]], "a:3"],
    ["400 parties à 54 % il y a un an, puis 40 à 40 %", {}, [["a", 400, 216, 365], ["a", 40, 16, 5], ["x", 300, 150, 60]], "a:3"],
    ["Jamais joué", {}, [["x", 300, 150]], "a:3"],
    ["60 % en bas (100), lu au milieu", {}, [["a", 100, 60], ["x", 300, 150]], "a:2"],
    ["60 % en bas (100) et 42 % au milieu (100) : bas", {}, [["a", 100, 60], ["a", 100, 42, 0, 2], ["x", 300, 150]], "a:3"],
    ["60 % en bas (100) et 42 % au milieu (100) : milieu", {}, [["a", 100, 60], ["a", 100, 42, 0, 2], ["x", 300, 150]], "a:2"],
];
console.log("\nScénarios, bonus en points de victoire\n");
console.table(
    scenarios.map(([name, winrates, blocks, key]) => {
        const now = 1000 * DAY;
        const games = blocks.flatMap(([championKey, count, wins, ago = 0, role = 3]) =>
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
        const inPoints = (rating: number) => ((ratingToWinrate(rating) - 0.5) * 100).toFixed(1);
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
