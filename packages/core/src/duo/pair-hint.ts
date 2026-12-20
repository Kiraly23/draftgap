// Which partner champion to pair with a suggestion, and when it is worth
// saying: only when the best pair beats the pair with the pool's strongest
// champion by more than the luck of the games.

import { Role } from "../models/Role";
import { DuoGame, pairOutlooks, PairOutlook, PoolData } from "./duo";

/** Where the map put each player in a game, when its timeline was read. */
export type GameRoles = Record<
    string,
    { me: { role?: Role }; partner: { role?: Role } } | undefined
>;

/**
 * The champions one of you played in a role together, most played first.
 * A game without a read timeline counts in the planned role: before the
 * timelines are read, that is all there is to go on.
 */
export function duoRolePool(
    games: DuoGame[],
    roles: GameRoles,
    side: "me" | "partner",
    role: Role,
    plannedRole: Role,
) {
    const counts = new Map<string, number>();
    for (const game of games) {
        const played = roles[game.gameId]?.[side].role ?? plannedRole;
        if (played !== role) continue;
        const key = game[side].championKey;
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts].sort((a, b) => b[1] - a[1]).map(([key]) => key);
}

/**
 * Below this pickrate in the role, a champion is off-role: its few games
 * there make a winrate on luck, and the draft would not offer it anyway.
 * Measured on patch 16.24: 0.5 % keeps 62 junglers (97.7 % of the jungle
 * picks) and 40 bottoms (96.8 %); every champion of the duo's pools clears
 * it (Mundo and Darius lowest, 0.89 % in the jungle).
 */
export const PAIR_HINT_MIN_PICKRATE = 0.005;

/**
 * How many standard errors the best of `k` pairs must clear the pair with
 * the pool's strongest champion by: the 97.5 % quantile of the largest of
 * k − 1 normal gaps that share the same reference (correlation 0.5), the
 * one-sided many-to-one (Dunnett) critical value. With every pair even, a
 * gap past it shows up one time in forty, whatever the size of the pool.
 *
 * Not `rangeThreshold`: that one is for the best minus the worst, a range;
 * here the reference is one fixed candidate, and only the best is tested
 * against it. The two agree at k = 2 (1.96).
 *
 * Computed by quadrature and checked by drawing 40 000 even pools per k:
 * 2.4 to 2.6 % false hints at every k from 2 to 20. A fixed 2 gave 4.3 % at
 * k = 3, 8.1 % at 6, 12.8 % at 10 and 19 % at 20, not one in forty.
 */
const MAX_GAP_QUANTILE: [number, number][] = [
    [2, 1.96],
    [3, 2.212],
    [4, 2.349],
    [5, 2.442],
    [6, 2.511],
    [7, 2.567],
    [8, 2.613],
    [9, 2.652],
    [10, 2.686],
    [12, 2.743],
    [15, 2.81],
    [20, 2.892],
];

/** The threshold above for `count` candidates, interpolated between rows. */
export function pairHintSigmas(count: number) {
    if (count <= MAX_GAP_QUANTILE[0][0]) return MAX_GAP_QUANTILE[0][1];
    for (let i = 1; i < MAX_GAP_QUANTILE.length; i++) {
        const [k, z] = MAX_GAP_QUANTILE[i];
        if (count <= k) {
            const [k0, z0] = MAX_GAP_QUANTILE[i - 1];
            return z0 + ((z - z0) * (count - k0)) / (k - k0);
        }
    }
    return MAX_GAP_QUANTILE[MAX_GAP_QUANTILE.length - 1][1];
}

export type PairHint = {
    /** The partner-side champion to pair with the row. */
    championKey: string;
    pair: PairOutlook;
    /** The pair with the pool's strongest champion on its own. */
    reference: PairOutlook;
    /** Rating of `pair` minus rating of `reference`. */
    gap: number;
    /** One standard error of `gap`. */
    gapError: number;
};

const ratingOf = (pair: PairOutlook) =>
    pair.mine.rating + pair.theirs.rating + (pair.synergy?.rating ?? 0);

/**
 * The other side's champion that makes the best pair with the row, when it
 * is not the one the pool's strength alone would pick, and the gap is more
 * than the luck of picking the best of the pool (`pairHintSigmas`). The other side's pool keeps the champions played
 * at least `minPickrate` in its role and not banned, picked or hovered.
 */
export function pairHint(
    data: PoolData,
    options: {
        row: { championKey: string; role: Role };
        other: { role: Role; pool: string[] };
        /** Whether the row is your side ("mine" in the pair) or the partner's. */
        rowSide: "mine" | "theirs";
        exclude?: ReadonlySet<string>;
        minPickrate?: number;
        /** Overrides `pairHintSigmas` of the candidates kept. */
        sigmas?: number;
    },
): PairHint | undefined {
    const { row, other, rowSide } = options;
    const minPickrate = options.minPickrate ?? PAIR_HINT_MIN_PICKRATE;
    const candidates = [...new Set(other.pool)].filter(
        (key) => key !== row.championKey && !options.exclude?.has(key),
    );
    if (candidates.length < 2) return undefined;

    const pairs =
        rowSide === "mine"
            ? pairOutlooks(data, row.role, other.role, {
                  minPickrate: 0,
                  among: { mine: [row.championKey], theirs: candidates },
                  // Pool against pool: every champion is one of yours
                  own: { mine: [row.championKey], theirs: candidates },
              })
            : pairOutlooks(data, other.role, row.role, {
                  minPickrate: 0,
                  among: { mine: candidates, theirs: [row.championKey] },
                  own: { mine: candidates, theirs: [row.championKey] },
              });
    const otherOf = (pair: PairOutlook) =>
        rowSide === "mine" ? pair.theirs : pair.mine;
    const kept = pairs.filter((pair) => otherOf(pair).pickrate >= minPickrate);
    if (kept.length < 2) return undefined;
    const top = kept[0];

    // The pool's strongest champion on its own would top most rows: the
    // hint is only worth showing when the pair changes the choice
    const strongest = kept.reduce((a, b) =>
        otherOf(b).winrate > otherOf(a).winrate ? b : a,
    );
    if (otherOf(top).championKey === otherOf(strongest).championKey) {
        return undefined;
    }

    // The row's own strength is in both pairs and cancels; the two other
    // champions and the two synergies are measured on separate games
    const gap = ratingOf(top) - ratingOf(strongest);
    const gapError = Math.hypot(
        otherOf(top).ratingError,
        otherOf(strongest).ratingError,
        top.synergy?.ratingError ?? 0,
        strongest.synergy?.ratingError ?? 0,
    );
    const sigmas = options.sigmas ?? pairHintSigmas(kept.length);
    if (!(gap > sigmas * gapError)) return undefined;

    return {
        championKey: otherOf(top).championKey,
        pair: top,
        reference: strongest,
        gap,
        gapError,
    };
}
