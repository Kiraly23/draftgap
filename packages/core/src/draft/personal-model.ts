import { Role } from "../models/Role";

/**
 * How you do on each champion compared with what was expected of you on it.
 *
 * Each game is a draw whose log-odds are the sum of
 *   - your level in that queue, and how it differs in that role,
 *   - the champion's strength in that role and rank, which is known,
 *   - your own edge on that champion in that role, which is what we want.
 *
 * The champion's strength is an offset, not something to learn: the draft
 * score holds it already, so an edge is only what your results say beyond it.
 * Your level is learned to be set aside: it is the same whichever champion
 * you pick. Level and edges have normal priors centred on zero and are fitted
 * together (Newton, then the curvature at the top gives the uncertainty), so
 * a few games barely leave zero and playing one champion only does not turn
 * your level into an edge on it.
 */

/** Log-odds per rating point. */
const LOGIT_PER_RATING = Math.LN10 / 400;
/** Log-odds per winrate point, near 50 %. */
const LOGIT_PER_POINT = 0.04;

export type PersonalGame = {
    championKey: string;
    role: Role;
    queueId: number;
    /** Milliseconds. */
    playedAt: number;
    win: boolean;
};

/**
 * Measured on simulated players (`apps/backtest/src/personal-simulation.ts`),
 * since the real spread between players is not in the data:
 * - with these very values, picks lose about 0.1 point at most to no bonus
 *   when players have no edge or a small one, make no difference around 2
 *   points, and gain from 3 points on, the more so with many games. It
 *   amounts to about 280 games before your record weighs as much as zero.
 * - no half-life wins everywhere: 180 days is within 0.1 point per pick of
 *   the best one, whether form changes over two months or never.
 */
export const PERSONAL_PRIORS = {
    /** Spread of a player's level around 50 %, in winrate points. */
    level: 3,
    /** Spread of a player's level between roles, in winrate points. */
    role: 1.5,
    /** Spread of a player's edges between champions, in winrate points. */
    edge: 3,
    /** Days after which a game counts half; Infinity weighs all the same. */
    halfLife: 180,
};
export type PersonalPriors = typeof PERSONAL_PRIORS;

export type PersonalEdge = {
    /** Rating points on top of the champion's strength. */
    rating: number;
    /** What is left unknown about the edge. */
    ratingStdError: number;
    /** The luck of your games that reaches `rating`: none without a game. */
    noise: number;
    /** From 0, nothing learned, to 1, the edge is known. */
    reliability: number;
    games: number;
    wins: number;
    /** Games once the old ones count less. */
    effectiveGames: number;
    /** Winrate your level and the champion's strength predicted. */
    expected: number;
};

const DAY = 24 * 3600 * 1000;
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

type Cell = {
    level: number;
    role: number;
    edge: number;
    offset: number;
    games: number;
    wins: number;
};

/** Cholesky factor, in place of the lower triangle. */
function factor(a: Float64Array[]) {
    for (let i = 0; i < a.length; i++) {
        for (let j = 0; j <= i; j++) {
            let sum = a[i][j];
            for (let k = 0; k < j; k++) sum -= a[i][k] * a[j][k];
            a[i][j] = i === j ? Math.sqrt(sum) : sum / a[j][j];
        }
    }
    return a;
}

function solve(l: Float64Array[], b: Float64Array) {
    const x = Float64Array.from(b);
    for (let i = 0; i < x.length; i++) {
        for (let k = 0; k < i; k++) x[i] -= l[i][k] * x[k];
        x[i] /= l[i][i];
    }
    for (let i = x.length - 1; i >= 0; i--) {
        for (let k = i + 1; k < x.length; k++) x[i] -= l[k][i] * x[k];
        x[i] /= l[i][i];
    }
    return x;
}

function fitAt(cells: Cell[], variances: Float64Array) {
    const n = variances.length;
    const x = new Float64Array(n);
    let l: Float64Array[] = [];
    for (let step = 0; step < 25; step++) {
        const gradient = x.map((value, i) => -value / variances[i]);
        const curvature = Array.from({ length: n }, (_, i) => {
            const row = new Float64Array(n);
            row[i] = 1 / variances[i];
            return row;
        });
        for (const c of cells) {
            const p = sigmoid(c.offset + x[c.level] + x[c.role] + x[c.edge]);
            const w = c.games * p * (1 - p);
            // Levels come first, then roles, then edges: always lower triangle
            const at = [c.level, c.role, c.edge];
            for (let i = 0; i < 3; i++) {
                gradient[at[i]] += c.wins - c.games * p;
                for (let j = 0; j <= i; j++) curvature[at[i]][at[j]] += w;
            }
        }
        l = factor(curvature);
        const move = solve(l, gradient);
        let largest = 0;
        for (let i = 0; i < n; i++) {
            x[i] += move[i];
            largest = Math.max(largest, Math.abs(move[i]));
        }
        if (largest < 1e-9) break;
    }
    return { x, l };
}

export function fitPersonalEdges(
    games: PersonalGame[],
    /** Rating of a champion in a role; undefined when the data lacks it. */
    strengthOf: (championKey: string, role: Role) => number | undefined,
    now: number,
    priors: PersonalPriors = PERSONAL_PRIORS,
): Record<string, PersonalEdge> {
    const levels = new Map<string, number>();
    const roles = new Map<string, number>();
    const edges = new Map<string, number>();
    const indexOf = (map: Map<string, number>, key: string) => {
        if (!map.has(key)) map.set(key, map.size);
        return map.get(key)!;
    };
    const cells = new Map<string, Cell>();
    const counts = new Map<string, { games: number; wins: number }>();
    for (const game of games) {
        const strength = strengthOf(game.championKey, game.role);
        if (strength === undefined || !Number.isFinite(strength)) continue;
        const edgeKey = `${game.championKey}:${game.role}`;
        const id = `${game.queueId}:${edgeKey}`;
        let cell = cells.get(id);
        if (!cell) {
            cell = {
                level: indexOf(levels, String(game.queueId)),
                role: indexOf(roles, `${game.queueId}:${game.role}`),
                edge: indexOf(edges, edgeKey),
                offset: strength * LOGIT_PER_RATING,
                games: 0,
                wins: 0,
            };
            cells.set(id, cell);
        }
        const age = Math.max(0, now - game.playedAt) / DAY;
        const weight = 2 ** (-age / priors.halfLife);
        cell.games += weight;
        const count = counts.get(edgeKey) ?? { games: 0, wins: 0 };
        count.games++;
        if (game.win) {
            cell.wins += weight;
            count.wins++;
        }
        counts.set(edgeKey, count);
    }
    if (!cells.size) return {};

    const list = [...cells.values()];
    const firstEdge = levels.size + roles.size;
    for (const cell of list) {
        cell.role += levels.size;
        cell.edge += firstEdge;
    }
    const size = firstEdge + edges.size;

    const variances = new Float64Array(size).map((_, i) => {
        const points =
            i < levels.size
                ? priors.level
                : i < firstEdge
                  ? priors.role
                  : priors.edge;
        return (points * LOGIT_PER_POINT) ** 2;
    });
    const { x, l } = fitAt(list, variances);

    const result: Record<string, PersonalEdge> = {};
    for (const [key, at] of edges) {
        const index = firstEdge + at;
        const unit = new Float64Array(size);
        unit[index] = 1;
        const left = solve(l, unit)[index];
        const prior = variances[index];
        const reliability = Math.min(1, Math.max(0, 1 - left / prior));
        const mine = list.filter((c) => c.edge === index);
        const effectiveGames = mine.reduce((s, c) => s + c.games, 0);
        const expectedWins = mine.reduce(
            (s, c) => s + c.games * sigmoid(c.offset + x[c.level] + x[c.role]),
            0,
        );
        result[key] = {
            rating: x[index] / LOGIT_PER_RATING,
            ratingStdError: Math.sqrt(left) / LOGIT_PER_RATING,
            noise:
                Math.sqrt(reliability * (1 - reliability) * prior) /
                LOGIT_PER_RATING,
            reliability,
            ...counts.get(key)!,
            effectiveGames,
            expected: expectedWins / effectiveGames,
        };
    }
    return result;
}

/** How far an edge can be trusted: about 50 and 190 recent games apart. */
export function edgeConfidence(edge: PersonalEdge | undefined) {
    if (!edge) return "none";
    if (edge.reliability < 0.15) return "low";
    return edge.reliability < 0.4 ? "medium" : "high";
}
