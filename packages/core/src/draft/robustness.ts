import type { Dataset } from "../models/dataset/Dataset";
import { Role, ROLES } from "../models/Role";
import {
    type AnalyzeDraftConfig,
    analyzeMatchup,
    matchupPriorGames,
    resolvePriorGames,
    resolveWeights,
} from "./analysis";
import { rolePickrates } from "./pickrate";
import { BLIND_EXPOSURE, PLAUSIBLE_PICKRATE } from "./pick-order";
import { adverseMean, roleReplies } from "./replies";
import type { WeightedTeamComp } from "./team-comp";

/** How many replies to fear are named. */
export const FEARED = 3;
/** Minimum probability of an assignment before naming a lane or a partner. */
export const SURE_ROLES = 0.8;
/** Unobserved matchups shrink to zero, which can make a sparse lane look safe. */
export const MIN_COVERAGE = 0.9;

export type FearedReply = {
    championKey: string;
    /** Where it would cost you most, when it can go to both halves. */
    role: Role;
    /** That they pick it in this role: the role open, then the champion. */
    probability: number;
    /** Matchup rating for you: negative, it costs you. */
    rating: number;
};

export type Exposure = {
    /** Smallest share of replies with observed matchups in any open role. */
    coverage: number;
    /** The enemy roles still to pick that you meet in lane. */
    from: Role[];
    /** Rating the likely replies bring on average: about zero. */
    expected: number;
    /** The same over the least favourable fifth of them. */
    adverse: number;
    /** What is lost when the reply is a bad one: expected minus adverse. */
    points: number;
    /**
     * What costs you most, by probability times loss. Only losses beyond twice
     * their error: on few games a counter would be named by chance.
     */
    feared: FearedReply[];
};

/** Enemy roles met in lane: yours, and both halves of the bottom lane. */
export const lanesOf = (role: Role) =>
    ROLES.filter((enemy) => BLIND_EXPOSURE[role][enemy] !== undefined);

/**
 * One line per champion, by what it costs. A champion played both as marksman
 * and support can only be picked once: its chances add up, as they exclude
 * each other, and its rating is their mean.
 */
function byChampion(replies: FearedReply[]) {
    const cost = (r: FearedReply) => r.probability * r.rating;
    const seen = new Map<string, FearedReply>();
    for (const reply of [...replies].sort((a, b) => cost(a) - cost(b))) {
        const first = seen.get(reply.championKey);
        if (!first) {
            seen.set(reply.championKey, { ...reply });
            continue;
        }
        const total = cost(first) + cost(reply);
        first.probability += reply.probability;
        first.rating = total / first.probability;
    }
    return [...seen.values()].sort((a, b) => cost(a) - cost(b));
}

/**
 * How badly a pick can be answered by those who have not picked yet. Only the
 * matchups of the pick itself: what a reply does to the rest of the team is
 * the same for every champion you could take.
 *
 * It is told next to the score and never enters it. The replies are averaged
 * by how likely they are, so a hard counter nobody plays frightens nobody.
 */
export function pickExposure(
    fullDataset: Dataset,
    championKey: string,
    role: Role,
    allyComps: WeightedTeamComp[],
    enemyComps: WeightedTeamComp[],
    config: AnalyzeDraftConfig,
    unavailable: Iterable<string> = [],
    /** How many replies to fear are kept. */
    limit = FEARED,
): Exposure | undefined {
    if (!fullDataset.championData[championKey]) return;
    const priors = resolvePriorGames(config);
    const weight = resolveWeights(config).matchup;
    const taken = new Set([
        ...unavailable,
        championKey,
        ...[...allyComps, ...enemyComps].flatMap(({ comp }) => [
            ...comp.values(),
        ]),
    ]);
    const enemies = enemyComps.length
        ? enemyComps
        : [{ comp: new Map<Role, string>(), probability: 1 }];
    const mass = enemies.reduce((s, c) => s + c.probability, 0);
    if (!(mass > 0)) return;

    const mine = new Map([[role, championKey]]);
    const result: Exposure = {
        coverage: 1,
        from: [],
        expected: 0,
        adverse: 0,
        points: 0,
        feared: [],
    };
    for (const enemyRole of lanesOf(role)) {
        let open = 0;
        const shares = new Map<string, number>();
        // Only their marksman or support weighs on the reply
        const byPartner = new Map<string | undefined, number>();
        const partnerRole =
            enemyRole === 3 ? 4 : enemyRole === 4 ? 3 : undefined;
        for (const { comp, probability } of enemies) {
            if (comp.has(enemyRole)) continue;
            const partner =
                partnerRole === undefined ? undefined : comp.get(partnerRole);
            byPartner.set(
                partner,
                (byPartner.get(partner) ?? 0) + probability / mass,
            );
            open += probability / mass;
        }
        if (open <= 0) continue;
        for (const [partner, share] of byPartner)
            for (const reply of roleReplies(
                fullDataset,
                enemyRole,
                mine,
                new Map(partner === undefined ? [] : [[partnerRole!, partner]]),
                taken,
                config,
            ))
                shares.set(
                    reply.championKey,
                    (shares.get(reply.championKey) ?? 0) +
                        (share / open) * reply.probability,
                );
        const outcomes = [...shares].map(([key, probability]) => {
            const { rating, ratingStdError, games } = analyzeMatchup(
                fullDataset,
                role,
                championKey,
                enemyRole,
                key,
                matchupPriorGames(priors, role, enemyRole),
            );
            return {
                championKey: key,
                role: enemyRole,
                probability,
                value: weight * rating,
                observed: games > 0,
                shown: weight > 0 && rating < -2 * ratingStdError,
            };
        });
        if (!outcomes.length) continue;
        result.coverage = Math.min(
            result.coverage,
            outcomes.reduce((s, o) => s + (o.observed ? o.probability : 0), 0),
        );
        result.from.push(enemyRole);
        result.expected +=
            open * outcomes.reduce((s, o) => s + o.probability * o.value, 0);
        result.adverse += open * adverseMean(outcomes);
        for (const { value, shown, championKey, role, probability } of outcomes)
            // Outside the role's own mean, a reply weighs by the chance that
            // the role is open at all
            if (shown)
                result.feared.push({
                    championKey,
                    role,
                    probability: open * probability,
                    rating: value,
                });
    }
    result.points = result.expected - result.adverse;
    result.feared = byChampion(result.feared).slice(0, limit);
    return result;
}

export type ExposureLevel = "low" | "medium" | "high";

/**
 * Where the exposure of a champion stands among those commonly played in the
 * role: its lowest third, the middle, or the highest. Champions played in less
 * than 1 % of the role's games get no word: with few games their matchups are
 * pulled to zero, and they would look safe for being unknown.
 *
 * The scale is that of a draft without bans, and does not move. What is placed
 * on it is the exposure as it stands: banning what beats a pick lowers it.
 */
export function exposureScale(
    fullDataset: Dataset,
    config: AnalyzeDraftConfig,
) {
    const pickrate = rolePickrates(fullDataset);
    const known = new Map<Role, { low: number; high: number }>();
    const bounds = (role: Role) => {
        let found = known.get(role);
        if (found) return found;
        const points = Object.keys(fullDataset.championData)
            .filter((key) => pickrate(key, role) >= PLAUSIBLE_PICKRATE)
            .map(
                (key) =>
                    pickExposure(fullDataset, key, role, [], [], config)!
                        .points,
            )
            .sort((a, b) => a - b);
        const at = (share: number) =>
            points[Math.floor(share * (points.length - 1))] ?? 0;
        found = { low: at(1 / 3), high: at(2 / 3) };
        known.set(role, found);
        return found;
    };
    /** Only for a lane still wholly open, as the bounds are. */
    return (
        championKey: string,
        role: Role,
        exposure = pickExposure(fullDataset, championKey, role, [], [], config),
    ): ExposureLevel | undefined => {
        if (!(pickrate(championKey, role) >= PLAUSIBLE_PICKRATE)) return;
        if (!exposure || exposure.coverage < MIN_COVERAGE ||
            resolveWeights(config).matchup <= 0) return;
        const { low, high } = bounds(role);
        const { points } = exposure;
        return points <= low ? "low" : points >= high ? "high" : "medium";
    };
}

export type LaneAnswer = {
    championKey: string;
    role: Role;
    rating: number;
    /** Beyond twice its error: the sign is not in doubt. */
    clear: boolean;
};

/**
 * How a pick does against the opponents already known in its lane. Already in
 * the score, through the matchups: this says how much of it is an answer.
 */
export function laneAnswers(
    fullDataset: Dataset,
    championKey: string,
    role: Role,
    enemy: Map<Role, string>,
    config: AnalyzeDraftConfig,
): LaneAnswer[] {
    if (!fullDataset.championData[championKey]) return [];
    const priors = resolvePriorGames(config);
    const weight = resolveWeights(config).matchup;
    return lanesOf(role).flatMap((enemyRole) => {
        const key = enemy.get(enemyRole);
        if (key === undefined) return [];
        const { rating, ratingStdError } = analyzeMatchup(
            fullDataset,
            role,
            championKey,
            enemyRole,
            key,
            matchupPriorGames(priors, role, enemyRole),
        );
        return {
            championKey: key,
            role: enemyRole,
            rating: weight * rating,
            clear: Math.abs(rating) > 2 * ratingStdError,
        };
    });
}
