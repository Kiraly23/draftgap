import type { Dataset } from "../models/dataset/Dataset";
import type { Role } from "../models/Role";
import { ratingToWinrate } from "../rating/ratings";
import { adviseMe } from "./advice";
import type { AnalyzeDraftConfig } from "./analysis";
import { facing, matchupShift } from "./fallbacks";
import { EXPOSURE_TIE, PLAUSIBLE_PICKRATE } from "./pick-order";
import { pairedGap } from "./recommendation";
import { enemyReplies, type RoleReplies } from "./replies";
import { lanesOf } from "./robustness";
import type { WeightedTeamComp } from "./team-comp";

type Reveal = {
    championKey: string;
    probability: number;
    role: Role;
    roles: { role: Role; probability: number }[];
};

/**
 * Condition on one upcoming lane pick. Equally open roles get equal weight.
 * The player sees a champion, not the hidden role of a flex pick.
 */
export function laneReveals(replies: RoleReplies[]) {
    const total = replies.reduce((s, x) => s + x.open, 0);
    if (!(total > 0)) return [];
    const seen = new Map<string, Reveal>();
    for (const { role, open, replies: choices } of replies) {
        for (const { championKey, probability } of choices) {
            const p = (probability * open) / total;
            if (!(p > 0)) continue;
            const reveal = seen.get(championKey) ?? {
                championKey,
                role,
                probability: 0,
                roles: [],
            };
            reveal.probability += p;
            reveal.roles.push({ role, probability: p });
            seen.set(championKey, reveal);
        }
    }
    for (const reveal of seen.values())
        for (const r of reveal.roles) r.probability /= reveal.probability;
    return [...seen.values()].sort((a, b) => b.probability - a.probability);
}

// Beyond the common replies keep the planned pick. No missing probability is
// reassigned to the shortlist. The chance of losing the plan is always counted.
const SWITCH_LIMIT = 24;
type Timing = {
    action: "early" | "wait" | "even" | "only";
    championKey: string;
    take: number;
    /** Difference in estimated points for waiting, not a measured gain. */
    points?: number;
    example?: { opponent: string; instead: string };
    replacement?: string;
};

/**
 * Relative value of the player's pick, one opposing lane reveal ahead.
 * The rest of the team and its score stay fixed. A lock removes our champion
 * from the enemy pool and changes the counterpick distribution. Waiting lets
 * the ordinary advice adapt, but may force a substitute. No future ban rate
 * is available, so this is explicitly a comparison after the bans.
 */
export function pickTiming(
    month: Dataset,
    allies: WeightedTeamComp[],
    enemies: WeightedTeamComp[],
    config: AnalyzeDraftConfig,
    input: Parameters<typeof adviseMe>[0],
): Timing | undefined {
    const current = adviseMe(input);
    const plan = current.pick?.suggestion;
    if (!plan || !month.championData[plan.championKey]) return;
    const { role, championKey } = plan;
    const available = allies.filter((a) => !a.comp.has(role));
    if (!available.length || !enemies.length) return;
    if (available.every((a) => a.comp.size >= 4)) return; // No one to swap with.
    // Each assignment buys at most one reveal. Split its mass between the
    // remaining lane roles. If both are filled there is no value in waiting
    // in this branch, even when a less likely assignment leaves a role open.
    const lanes = lanesOf(role);
    const total = enemies.reduce((sum, e) => sum + e.probability, 0);
    let open = 0;
    const possible = enemies.flatMap(({ comp, probability }) => {
        const remaining = lanes.filter((lane) => !comp.has(lane)).length;
        if (!remaining) return [];
        open += probability;
        return [{ comp, probability: probability / remaining }];
    });
    if (!(open > 0) || !(total > 0)) return;
    const chance = open / total;
    const reveal = (side: WeightedTeamComp[]) =>
        laneReveals(
            enemyReplies(
                month,
                side,
                possible,
                config,
                input.rules.bans,
                {},
                lanes,
            ),
        );
    const wait = reveal(available);
    if (!wait.length) return;
    const take =
        chance *
        (wait.find((x) => x.championKey === championKey)?.probability ?? 0);
    const only = current.legal.length === 1;
    if (only && take >= PLAUSIBLE_PICKRATE)
        return { action: "only", championKey, take };
    if (only) return;

    const lock = reveal(
        available.map(({ comp, probability }) => ({
            comp: new Map(comp).set(role, championKey),
            probability,
        })),
    );
    if (!lock.length) return;
    const shift = matchupShift(month, config);
    const now = lock.reduce(
        (sum, r) => sum + r.probability * shift(plan, r).rating,
        0,
    );
    let later = 0;
    let biggest = 0;
    let example: Timing["example"];
    let replacement: string | undefined;
    const baseline = plan.draftResult.totalRating;
    for (const [index, reply] of wait.entries()) {
        const { probability, championKey: opponent } = reply;
        const taken = opponent === championKey;
        if (!taken && index >= SWITCH_LIMIT) {
            later += probability * shift(plan, reply).rating;
            continue;
        }
        // Already filtered by role, ownership, bans, favourites and Nuzlocke.
        // With two or more legal picks the current pool cannot be emptied by one.
        const rows = facing(current.legal, month, reply, config);
        const decision = adviseMe({ ...input, rows, theory: rows });
        const alternative = decision.pick?.suggestion;
        if (!alternative) return;
        const value = alternative.draftResult.totalRating - baseline;
        if (taken) {
            replacement = alternative.championKey;
            later += probability * value;
            continue;
        }
        const stay = rows.find((s) => s.championKey === championKey)!;
        const staying = stay.draftResult.totalRating - baseline;
        const gap = pairedGap(alternative, stay);
        // Do not reward switching on noise, or a score advantage we could
        // have obtained before seeing this opponent.
        let gain = 0;
        if (
            gap &&
            gap.gap > 2 * gap.error &&
            !decision.keepable.has(championKey)
        ) {
            const prior = current.legal.find(
                (s) => s.championKey === alternative.championKey,
            )!;
            gain = Math.max(
                0,
                value -
                    staying -
                    Math.max(0, prior.draftResult.totalRating - baseline),
            );
        }
        if (probability * gain > biggest) {
            biggest = probability * gain;
            example = { opponent, instead: alternative.championKey };
        }
        later += probability * (staying + gain);
    }
    const points =
        100 *
        chance *
        (ratingToWinrate(baseline + later) - ratingToWinrate(baseline + now));
    if (!Number.isFinite(points)) return;
    return {
        championKey,
        take,
        points,
        example,
        replacement,
        action:
            points > EXPOSURE_TIE
                ? "wait"
                : points < -EXPOSURE_TIE
                  ? "early"
                  : "even",
    };
}
