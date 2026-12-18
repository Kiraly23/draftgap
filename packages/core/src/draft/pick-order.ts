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
 * The figure is the raw one, the matchups as `analyzeMatchup` reads them.
 * They are already shrunk towards zero, and that shrink roughly cancels the
 * luck of taking the worst of fifty. Checked by simulation (30 days to
 * 2026-12-11): taking the current estimates as the truth, drawing noisy
 * games on them and shrinking again, the raw figure lands within −10 % to
 * +3 % of the true cost, and 0 to +20 % above the cost the enemy actually
 * inflicts when he counters on estimates. Subtracting what matchups with no
 * effect read (0.8 to 1.4 pt), as was done before, came out 40 to 55 % under
 * the true cost. With truth at half the estimates the raw figure is 20 to
 * 60 % over, at 1.5 times them 5 to 20 % under: it is the right size if the
 * estimates are, not a lower bound.
 *
 * Measured on emerald_plus, 30 days ending 2026-12-11 (patch 16.24), with the
 * dataset's matchup priors at medium risk. Mine on the rows, the enemy role
 * that picks after me on the columns:
 *
 *            Top    Jgl    Mid    Bot    Sup
 *   Top     3.34   1.64   1.47   1.36   1.27    lane [3.15, 3.56]
 *   Jgl     1.57   2.43   1.73   1.51   1.63    lane [2.27, 2.61]
 *   Mid     1.47   1.88   2.91   1.42   1.45    lane [2.72, 3.11]
 *   Bot     1.41   1.70   1.48   2.09   1.88    lane [3.74, 4.21]
 *   Sup     1.35   1.83   1.47   2.16   2.18    lane [4.01, 4.70]
 *
 * (90 % bootstrap over my champions; for the two bottom rows, both bottom
 * columns summed.) Only the lane opponent is counted, plus the other half of
 * the bottom lane: those two are in lane all game, and an enemy support
 * picking into your marksman is common. The other cells read 1.3 to 1.9 pt,
 * but a player picks for his own lane: a jungler chosen to punish your top
 * is rare enough to be left out. That is a stance, not a measurement.
 *
 * Bot lane minus jungle is +1.53 [1.25, 1.83] with both bottom columns,
 * −0.35 [−0.60, −0.10] with the enemy marksman alone. Taking the single worst
 * instead of three, with a 2 % floor, moves every figure up by 0.1 to 0.5 pt
 * and keeps the order (−0.70 [−1.09, −0.35] for the second).
 */
export const BLIND_EXPOSURE: Record<Role, Partial<Record<Role, number>>> = {
    0: { 0: 3.34 },
    1: { 1: 2.43 },
    2: { 2: 2.91 },
    3: { 3: 2.09, 4: 1.88 },
    4: { 4: 2.18, 3: 2.16 },
};

/**
 * Under this gap two roles are called even: the 90 % interval of a difference
 * between two lane figures spans about ±0.25 pt for one column each, ±0.4 pt
 * with a bottom lane's two, ±0.4 pt too with the variant above.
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
     * played. Raw, as `BLIND_EXPOSURE`: the shrink of the matchups roughly
     * offsets the luck of taking the worst three, so it is about the loss to
     * expect when countered.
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
