import { Dataset } from "../models/dataset/Dataset";
import { Role, ROLES } from "../models/Role";
import { ratingToWinrate } from "../rating/ratings";
import {
    AnalyzeDraftConfig,
    analyzeChampion,
    analyzeDuo,
    analyzeMatchup,
    matchupPriorGames,
    resolvePriorGames,
    resolveWeights,
} from "./analysis";
import { WeightedTeamComp } from "./team-comp";
import { getStats } from "./utils";

/**
 * How much the last to pick in a lane leans towards what beats the champion
 * already there: a pick is e^(lean × advantage) times as likely as its
 * popularity says, the advantage being its matchup in winrate points.
 *
 * Measured by `apps/backtest/src/replies-measure.ts` on emerald and above.
 * The datasets do not say who picked first, but a lean makes lopsided matchups
 * more frequent whichever side is favoured, and they are, in every lane and
 * not between roles that do not meet. It is the balance of counterpicks and
 * of the bans that prevent them.
 *
 * Two estimates, December 2026: the excess of lopsided matchups (0.17, 0.12,
 * 0.10, 0.12, 0.07 from top to support), and the lean that best predicts the
 * pairs played (0.25, 0.14, 0.14, 0.04, 0.04). The smaller of the two is kept.
 * On later games it is worth 0.008 bit a game in the top lane and 0.001 or
 * less elsewhere, against 0.23 for the marksman and support pairing.
 */
export const COUNTER_LEAN: Record<Role, number> = {
    0: 0.17,
    1: 0.12,
    2: 0.1,
    3: 0.04,
    4: 0.04,
};

/**
 * Games of the expected count added to a marksman and support pair before
 * reading how much more it is played than chance.
 */
export const PAIR_PRIOR_GAMES = 50;

const PARTNER: Partial<Record<Role, Role>> = { 3: 4, 4: 3 };

/** The share of the least favourable replies averaged as the adverse case. */
export const ADVERSE_SHARE = 0.2;

export type ReplyModel = {
    /** The lean towards counterpicks: `COUNTER_LEAN` times this. */
    counter?: number;
    /** Whether the marksman or support already there weighs on the other. */
    pairing?: boolean;
};

export type Reply = { championKey: string; probability: number };

export type RoleReplies = {
    role: Role;
    /** How likely the role is still open, over the possible assignments. */
    open: number;
    /** Given that it is: the probabilities sum to 1. */
    replies: Reply[];
};

const points = (rating: number) => (ratingToWinrate(rating) - 0.5) * 100;

/**
 * What the enemy may play in a role, given one assignment of both teams:
 * popularity in the role, times the lean against the lane opponent when it is
 * known, times how much more than chance the pick goes with their marksman or
 * support. Everything `taken` is out before the shares are made to sum to 1.
 *
 * Popularity counts the games where a champion was banned, so one banned half
 * of the time is about twice as likely as said here once left open. The
 * dataset has no banrate to correct it.
 */
export function roleReplies(
    fullDataset: Dataset,
    role: Role,
    ally: Map<Role, string>,
    enemy: Map<Role, string>,
    taken: ReadonlySet<string>,
    config: AnalyzeDraftConfig,
    { counter = 1, pairing = true }: ReplyModel = {},
): Reply[] {
    const priors = resolvePriorGames(config);
    const opponent = ally.get(role);
    const partnerRole = pairing ? PARTNER[role] : undefined;
    const partner =
        partnerRole === undefined ? undefined : enemy.get(partnerRole);
    const partnerGames =
        partner === undefined
            ? 0
            : getStats(fullDataset, partner, partnerRole!).games;
    const keys = Object.keys(fullDataset.championData);
    const roleGames = keys.reduce(
        (sum, key) => sum + getStats(fullDataset, key, role).games,
        0,
    );

    const replies: Reply[] = [];
    let total = 0;
    for (const championKey of keys) {
        const { games } = getStats(fullDataset, championKey, role);
        if (games <= 0 || taken.has(championKey)) continue;
        let weight = games;
        if (opponent !== undefined && counter > 0) {
            const advantage = analyzeMatchup(
                fullDataset,
                role,
                championKey,
                role,
                opponent,
                matchupPriorGames(priors, role, role),
            ).rating;
            weight *= Math.exp(
                counter * COUNTER_LEAN[role] * points(advantage),
            );
        }
        if (partner !== undefined && partnerGames > 0) {
            const together = getStats(
                fullDataset,
                championKey,
                role,
                "duo",
                partnerRole!,
                partner,
            ).games;
            const expected = (games * partnerGames) / roleGames;
            weight *=
                (together + PAIR_PRIOR_GAMES) / (expected + PAIR_PRIOR_GAMES);
        }
        if (!Number.isFinite(weight)) continue;
        total += weight;
        replies.push({ championKey, probability: weight });
    }
    for (const reply of replies) reply.probability /= total;
    return replies.sort((a, b) => b.probability - a.probability);
}

const takenBy = (
    comps: WeightedTeamComp[][],
    unavailable: Iterable<string> = [],
) =>
    new Set([
        ...unavailable,
        ...comps.flat().flatMap(({ comp }) => [...comp.values()]),
    ]);

/**
 * The enemy's possible replies in each role they may still have to fill,
 * averaged over the plausible assignments of both teams.
 *
 * `unavailable` is what nobody can pick: the bans. It must not hold the
 * limits that are yours alone, such as the champions you do not own, your
 * pool, or your Nuzlocke box: the enemy is not bound by them.
 */
export function enemyReplies(
    fullDataset: Dataset,
    allyComps: WeightedTeamComp[],
    enemyComps: WeightedTeamComp[],
    config: AnalyzeDraftConfig,
    unavailable: Iterable<string> = [],
    model: ReplyModel = {},
    roles: readonly Role[] = ROLES,
): RoleReplies[] {
    const taken = takenBy([allyComps, enemyComps], unavailable);
    const mass =
        allyComps.reduce((s, c) => s + c.probability, 0) *
        enemyComps.reduce((s, c) => s + c.probability, 0);
    if (!(mass > 0)) return [];

    const result: RoleReplies[] = [];
    for (const role of roles) {
        let open = 0;
        const shares = new Map<string, number>();
        // Assignments that agree on what matters here share one computation
        const known = new Map<string, Reply[]>();
        for (const ally of allyComps) {
            for (const enemy of enemyComps) {
                const weight = (ally.probability * enemy.probability) / mass;
                if (weight <= 0 || enemy.comp.has(role)) continue;
                const partner = PARTNER[role];
                const id = `${ally.comp.get(role)}/${partner === undefined ? "" : enemy.comp.get(partner)}`;
                let replies = known.get(id);
                if (!replies) {
                    replies = roleReplies(
                        fullDataset,
                        role,
                        ally.comp,
                        enemy.comp,
                        taken,
                        config,
                        model,
                    );
                    known.set(id, replies);
                }
                if (!replies.length) continue;
                open += weight;
                for (const { championKey, probability } of replies)
                    shares.set(
                        championKey,
                        (shares.get(championKey) ?? 0) + weight * probability,
                    );
            }
        }
        if (open <= 0) continue;
        result.push({
            role,
            open,
            replies: [...shares]
                .map(([championKey, share]) => ({
                    championKey,
                    probability: share / open,
                }))
                .sort((a, b) => b.probability - a.probability),
        });
    }
    return result;
}

/**
 * What your side's rating becomes, against what it was, when the enemy adds a
 * champion: its strength, its duos with its team, and its matchups against
 * yours. The draft rating is a sum, so this is all that changes in it, and it
 * equals a full `analyzeDraft` with the champion minus one without.
 */
export function replyChange(
    dataset: Dataset,
    fullDataset: Dataset,
    ally: Map<Role, string>,
    enemy: Map<Role, string>,
    role: Role,
    championKey: string,
    config: AnalyzeDraftConfig,
) {
    const priors = resolvePriorGames(config);
    const weights = resolveWeights(config);
    let change = config.ignoreChampionWinrates
        ? 0
        : -weights.champion *
          analyzeChampion(
              dataset,
              fullDataset,
              role,
              championKey,
              priors.champion,
          ).rating;
    for (const [otherRole, other] of enemy) {
        // In role order, as the full analysis takes them
        const [a, b] =
            otherRole < role
                ? ([
                      [otherRole, other],
                      [role, championKey],
                  ] as const)
                : ([
                      [role, championKey],
                      [otherRole, other],
                  ] as const);
        change -=
            weights.duo *
            analyzeDuo(fullDataset, a[0], a[1], b[0], b[1], priors.duo).rating;
    }
    for (const [allyRole, mine] of ally)
        change +=
            weights.matchup *
            analyzeMatchup(
                fullDataset,
                allyRole,
                mine,
                role,
                championKey,
                matchupPriorGames(priors, allyRole, role),
            ).rating;
    return change;
}

/** Mean of the lowest values holding `share` of the probability. */
export function adverseMean(
    outcomes: { value: number; probability: number }[],
    share = ADVERSE_SHARE,
) {
    const total = outcomes.reduce((s, o) => s + o.probability, 0);
    if (total <= 0) return 0;
    let left = share * total;
    let sum = 0;
    for (const o of [...outcomes].sort((a, b) => a.value - b.value)) {
        const used = Math.min(left, o.probability);
        sum += used * o.value;
        left -= used;
        if (left <= 0) break;
    }
    return sum / (share * total);
}

export type ReplyOutlook = {
    role: Role;
    open: number;
    /** Average change of your side's rating over the likely replies. */
    expected: number;
    /**
     * The same over the least favourable fifth of them. Told apart as a risk:
     * it never enters `expected`, nor the score.
     */
    adverse: number;
    /** The replies, with what each does to your rating. */
    replies: (Reply & { change: number })[];
};

/**
 * How your draft stands once the enemy has answered, role by role. To judge a
 * pick, put it in `allyComps`. The matchup of a reply makes it likelier and
 * makes it hurt more: the first only weighs the average, the rating itself
 * counts each matchup once.
 */
export function replyOutlook(
    dataset: Dataset,
    fullDataset: Dataset,
    allyComps: WeightedTeamComp[],
    enemyComps: WeightedTeamComp[],
    config: AnalyzeDraftConfig,
    unavailable: Iterable<string> = [],
    model: ReplyModel = {},
): ReplyOutlook[] {
    const taken = takenBy([allyComps, enemyComps], unavailable);
    const mass =
        allyComps.reduce((s, c) => s + c.probability, 0) *
        enemyComps.reduce((s, c) => s + c.probability, 0);
    if (!(mass > 0)) return [];

    const result: ReplyOutlook[] = [];
    for (const role of ROLES) {
        let open = 0;
        const outcomes: { value: number; probability: number }[] = [];
        const byChampion = new Map<string, { share: number; sum: number }>();
        for (const ally of allyComps) {
            for (const enemy of enemyComps) {
                const weight = (ally.probability * enemy.probability) / mass;
                if (weight <= 0 || enemy.comp.has(role)) continue;
                const replies = roleReplies(
                    fullDataset,
                    role,
                    ally.comp,
                    enemy.comp,
                    taken,
                    config,
                    model,
                );
                if (!replies.length) continue;
                open += weight;
                for (const { championKey, probability } of replies) {
                    const value = replyChange(
                        dataset,
                        fullDataset,
                        ally.comp,
                        enemy.comp,
                        role,
                        championKey,
                        config,
                    );
                    const share = weight * probability;
                    outcomes.push({ value, probability: share });
                    const seen = byChampion.get(championKey) ?? {
                        share: 0,
                        sum: 0,
                    };
                    seen.share += share;
                    seen.sum += share * value;
                    byChampion.set(championKey, seen);
                }
            }
        }
        if (open <= 0) continue;
        result.push({
            role,
            open,
            expected:
                outcomes.reduce((s, o) => s + o.probability * o.value, 0) /
                open,
            adverse: adverseMean(outcomes),
            replies: [...byChampion]
                .map(([championKey, { share, sum }]) => ({
                    championKey,
                    probability: share / open,
                    change: sum / share,
                }))
                .sort((a, b) => b.probability - a.probability),
        });
    }
    return result;
}
