import { Dataset } from "../models/dataset/Dataset";
import { Role, ROLES } from "../models/Role";
import {
    AnalyzeDraftConfig,
    analyzeMatchup,
    matchupPriorGames,
    resolvePriorGames,
} from "./analysis";
import { rolePickrates } from "./pickrate";

/**
 * What it costs, in winrate points, to lock a role while the enemy can still
 * pick into it: the average of a champion's matchups, weighted by how often
 * each opponent is played, minus the average of its three worst among the
 * opponents played in 1 % of the role's games or more. Averaged over the
 * champions of the role by pickrate. The model is antisymmetric, so it is
 * also what picking last in that role is worth, when your pool has the
 * counter.
 *
 * The worst of fifty noisy matchups is worse than the true worst, so the
 * same figure was computed on matchups simulated with no effect at all and
 * subtracted (about 0.8 to 1.4 pt per cell, stable to ±0.05 across draws).
 * What is left is the part that is real.
 *
 * Measured on emerald_plus, 30 days ending 2026-12-11 (patch 16.24), with the
 * dataset's matchup priors at medium risk. Mine on the rows, the enemy role
 * that picks after me on the columns, 90 % bootstrap over the champions:
 *
 *            Top    Jgl    Mid    Bot    Sup
 *   Top     1.94   0.58   0.48   0.50   0.32    lane [1.74, 2.17]
 *   Jgl     0.53   1.06   0.76   0.70   0.68    lane [0.89, 1.24]
 *   Mid     0.43   0.85   1.73   0.63   0.53    lane [1.54, 1.94]
 *   Bot     0.52   0.78   0.68   1.27   1.07    lane [1.11, 1.46]
 *   Sup     0.33   0.84   0.56   1.40   1.08    lane [0.88, 1.28]
 *
 * Only the lane opponent is counted, plus the other half of the bottom lane:
 * an enemy support picking into your marksman is common and weighs as much as
 * the enemy marksman doing it, well above the other cross cells. A jungler
 * picked to punish your top is rare enough to be left out.
 *
 * Taking the single worst instead of three, with a 2 % floor, moves every
 * figure by about +0.3 pt and keeps the order, except jungle and bottom lane
 * alone, which swap (Bot − Jgl was +0.21 [−0.03, 0.47], then −0.24
 * [−0.61, 0.14]): those two are even on their lane alone.
 */
export const BLIND_EXPOSURE: Record<Role, Partial<Record<Role, number>>> = {
    0: { 0: 1.94 },
    1: { 1: 1.06 },
    2: { 2: 1.73 },
    3: { 3: 1.27, 4: 1.07 },
    4: { 4: 1.08, 3: 1.4 },
};

/**
 * Under this gap two roles are called even: the 90 % interval of a difference
 * between two lane figures spans about ±0.25 pt, ±0.4 pt with the variant
 * above.
 */
export const EXPOSURE_TIE = 0.4;

/** Picked in 1 % of a role's games or more: what the enemy plausibly plays. */
export const PLAUSIBLE_PICKRATE = 0.01;

/** How many of the worst matchups the enemy is taken to choose among. */
export const COUNTER_CHOICES = 3;

export type RoleExposure = {
    role: Role;
    /** Winrate points lost on average by locking it now (see above). */
    points: number;
    /** The enemy roles still to pick that it is exposed to. */
    from: Role[];
};

export type PickOrderAdvice = {
    /** The open roles, the safest to lock first. */
    roles: RoleExposure[];
    /** The one to lock first, unless all of them are even. */
    blindFirst?: Role;
    /** The one to keep for last, unless all of them are even. */
    keepLast?: Role;
    /** Exposure of the one kept for last minus the one locked first. */
    gap: number;
    tied: boolean;
};

/**
 * Which of your open roles to lock first and which to keep for last: the one
 * the enemy can punish the least, among those whose counters are still to
 * pick, goes first. A role whose opponents have all picked is exposed to
 * nothing: it is already the counter-pick.
 */
export function pickOrder(
    openRoles: Iterable<Role>,
    enemyPicked: Iterable<Role>,
): PickOrderAdvice {
    const picked = new Set(enemyPicked);
    const roles = [...new Set(openRoles)]
        .map((role): RoleExposure => {
            const from = ROLES.filter(
                (enemy) =>
                    BLIND_EXPOSURE[role][enemy] !== undefined &&
                    !picked.has(enemy),
            );
            let points = 0;
            for (const enemy of from) points += BLIND_EXPOSURE[role][enemy]!;
            return { role, points, from };
        })
        .sort((a, b) => a.points - b.points || a.role - b.role);

    if (roles.length < 2) return { roles, gap: 0, tied: true };

    const first = roles[0];
    const last = roles[roles.length - 1];
    const gap = last.points - first.points;
    const tied = gap < EXPOSURE_TIE;
    return {
        roles,
        blindFirst: tied ? undefined : first.role,
        keepLast: tied ? undefined : last.role,
        gap,
        tied,
    };
}

export type Counter = {
    championKey: string;
    role: Role;
    /** Matchup rating for you: negative when it counters you. */
    rating: number;
    ratingStdError: number;
    pickrate: number;
};

export type CounterRisk = {
    /** Its worst plausible opponents still to pick, the worst first. */
    counters: Counter[];
    /**
     * Rating lost when the enemy picks one of them rather than what is usually
     * played: the noise left in is about 0.8 to 1.4 pt (see `BLIND_EXPOSURE`),
     * so this reads as a ranking between champions, not as a loss to expect.
     */
    risk: number;
};

/**
 * Who can still pick into a champion locked in a role, and by how much: its
 * three worst matchups among the plausible picks of the enemy roles still to
 * pick that face it (its lane, and both halves of the bottom lane).
 *
 * `anticipateEnemyResponse` already scores suggestions after the enemy's
 * whole answer; this names the counters, which it does not.
 */
export function counterRisk(
    fullDataset: Dataset,
    championKey: string,
    role: Role,
    enemyPicked: Iterable<Role>,
    config: AnalyzeDraftConfig,
    unavailable: Iterable<string> = [],
): CounterRisk {
    const priors = resolvePriorGames(config);
    const pickrate = rolePickrates(fullDataset);
    const picked = new Set(enemyPicked);
    const taken = new Set(unavailable);
    taken.add(championKey);

    const facing = ROLES.filter(
        (enemy) =>
            BLIND_EXPOSURE[role][enemy] !== undefined && !picked.has(enemy),
    );
    if (!fullDataset.championData[championKey] || !facing.length) {
        return { counters: [], risk: 0 };
    }

    const candidates: Counter[] = [];
    let weighted = 0;
    let total = 0;
    for (const enemy of facing) {
        for (const enemyKey of Object.keys(fullDataset.championData)) {
            if (taken.has(enemyKey)) continue;
            const share = pickrate(enemyKey, enemy);
            if (share < PLAUSIBLE_PICKRATE) continue;
            const matchup = analyzeMatchup(
                fullDataset,
                role,
                championKey,
                enemy,
                enemyKey,
                matchupPriorGames(priors, role, enemy),
            );
            weighted += share * matchup.rating;
            total += share;
            candidates.push({
                championKey: enemyKey,
                role: enemy,
                rating: matchup.rating,
                ratingStdError: matchup.ratingStdError,
                pickrate: share,
            });
        }
    }
    if (!candidates.length) return { counters: [], risk: 0 };

    const counters = candidates
        .sort((a, b) => a.rating - b.rating)
        .slice(0, COUNTER_CHOICES);
    const worst = counters.reduce((s, c) => s + c.rating, 0) / counters.length;
    return { counters, risk: weighted / total - worst };
}
