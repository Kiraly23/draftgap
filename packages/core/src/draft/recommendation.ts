import type { Role } from "../models/Role";
import type { TieBreak } from "../models/user/Config";
import type { Suggestion } from "./suggestions";

export type PickRules = {
    bans: ReadonlySet<string>;
    /** Omit for another player or when the client has no inventory. */
    owned?: ReadonlySet<string>;
    playerRole?: Role;
    objective: TieBreak;
    favourite: (key: string, role: Role) => boolean;
    mastery: (key: string) => number;
    /**
     * Winrate points below the best estimate past which the champion you know
     * best is no longer preferred. Absent leaves it every statistical tie.
     */
    masteryCap?: number;
};

export function playable(
    pick: Suggestion,
    { bans, owned }: Pick<PickRules, "bans" | "owned">,
) {
    return !bans.has(pick.championKey) &&
        (!owned?.size || owned.has(pick.championKey)) &&
        Number.isFinite(pick.draftResult.totalRating) &&
        Number.isFinite(pick.draftResult.ratingStdError) &&
        Number.isFinite(pick.draftResult.winrate) &&
        pick.draftResult.winrate >= 0 && pick.draftResult.winrate <= 1;
}

/**
 * Compare on the additive rating scale. A locked ally is the same random
 * variable on both sides. Only the two candidates' own terms contribute
 * sampling noise. Remaining candidate terms are assumed independent within
 * each scenario. With fixed role probabilities, the weighted mean of the
 * conditional standard errors bounds the error of the expected gap even
 * when scenarios reuse the same data. Role dispersion belongs in floor().
 */
export function pairedGap(a: Suggestion, b: Suggestion) {
    if (a.role !== b.role || !a.effects || !b.effects) return;
    let mass = 0;
    let weightedGap = 0;
    let weightedError = 0;
    for (const x of a.effects) {
        const y = b.effects.find((v) => v.scenario === x.scenario);
        if (!y || x.weight <= 0) continue;
        mass += x.weight;
        weightedGap += x.weight * (x.rating - y.rating);
        weightedError += x.weight * Math.sqrt(x.variance + y.variance);
    }
    if (!mass) return;
    return { gap: weightedGap / mass, error: weightedError / mass };
}

function floor(pick: Suggestion) {
    const effects = pick.effects;
    if (!effects?.length)
        return pick.draftResult.totalRating - pick.draftResult.ratingStdError;

    const mass = effects.reduce((s, e) => s + e.weight, 0);
    const mean = effects.reduce((s, e) => s + e.weight * e.rating, 0) / mass;
    const variance = effects.reduce(
        (s, e) => s + e.weight * (e.variance + (e.rating - mean) ** 2), 0,
    ) / mass;
    return mean - Math.sqrt(variance);
}

export type Advice = {
    suggestion: Suggestion;
    reason: TieBreak | "favourite" | "best";
    contenderCount: number;
    masteryPoints?: number;
};

export function recommend(rows: Suggestion[], rules: PickRules) {
    const legal = rows.filter((s) => playable(s, rules));
    const tied = new Set<string>();
    /**
     * Picks an earlier advice may be left on without breaking a rule: those
     * tied, among your favourites when there are some, and within the cap.
     */
    const keepable = new Set<string>();
    const result = (pick?: Advice) => {
        if (pick) keepable.add(pick.suggestion.championKey);
        return { pick, tied, keepable, legal };
    };
    if (!legal.length) return result();

    const best = legal.reduce((a, b) =>
        b.draftResult.totalRating > a.draftResult.totalRating ? b : a,
    );
    const contenders = legal.filter((s) => {
        if (s === best) return true;
        const delta = pairedGap(best, s);
        return delta && Math.abs(delta.gap) <= 2 * delta.error;
    });
    for (const s of contenders) tied.add(`${s.championKey}:${s.role}`);
    const contenderCount = contenders.length;
    if (contenderCount === 1 || best.role !== rules.playerRole)
        return result({ suggestion: best, reason: "best", contenderCount });

    const strongest = (choices: Suggestion[]) =>
        choices.reduce((a, b) => floor(b) > floor(a) ? b : a);
    const favourites = contenders.filter((s) =>
        rules.favourite(s.championKey, s.role),
    );
    for (const s of favourites) keepable.add(s.championKey);
    if (favourites.length)
        return result({
            suggestion: strongest(favourites), reason: "favourite", contenderCount,
        });

    const points = (s: Suggestion) => rules.mastery(s.championKey);
    // The estimates hold your own results already: the cap bears on what
    // mastery alone may give up, never on an edge your games have shown
    const cap =
        (rules.objective === "familiar"
            ? (rules.masteryCap ?? Infinity)
            : Infinity) / 100;
    const close = contenders.filter(
        (s) => best.draftResult.winrate - s.draftResult.winrate <= cap + 1e-9,
    );
    for (const s of close) keepable.add(s.championKey);
    if (rules.objective !== "solid" && close.some((s) => points(s) > 0)) {
        const choose = rules.objective === "learn" ? Math.min : Math.max;
        const target = choose(...close.map(points));
        return result({
            suggestion: strongest(close.filter((s) => points(s) === target)),
            reason: rules.objective,
            masteryPoints: target,
            contenderCount,
        });
    }
    return result({
        suggestion: strongest(contenders), reason: "solid", contenderCount,
    });
}

/**
 * Advice kept to a pool. When none of it can be picked, the best of the other
 * champions, told apart by `outside`.
 */
export function recommendFromPool(
    rows: Suggestion[],
    rules: PickRules,
    pool: ReadonlySet<string>,
) {
    const advice = recommend(
        rows.filter((s) => pool.has(s.championKey)),
        rules,
    );
    if (advice.pick) return { ...advice, outside: false };
    const other = recommend(rows, rules);
    return { ...other, outside: !!other.pick };
}
