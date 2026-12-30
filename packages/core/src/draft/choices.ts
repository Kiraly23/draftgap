import { pairedGap, type Advice } from "./recommendation";
import type { Suggestion } from "./suggestions";

/** Keep the actual tie-break winner first, then rank alternatives by score.
 * The player may have pinned a favourite with a slightly lower estimate. */
export function rankedChoices(legal: Suggestion[], pick?: Advice) {
    if (!pick || !legal.includes(pick.suggestion)) return [];
    const first = pick.suggestion;
    const rest = legal
        .filter((s) => s.role === first.role && s.championKey !== first.championKey)
        .sort((a, b) => b.draftResult.totalRating - a.draftResult.totalRating);
    return [first, ...rest];
}

/** Optimal (also used without player history) is scored separately from the
 * table. Only resolve a still-current card, and only to a row still on offer. */
export function choiceRow(card: Suggestion, choices: Suggestion[], rows: Suggestion[]) {
    if (!choices.includes(card)) return;
    return rows.find((s) => s.role === card.role && s.championKey === card.championKey);
}

/** Re-resolve keys against the current draft so a ban, hover or dataset
 * refresh can never leave a stale score or an unavailable pick on screen. */
export function resolvePair(options: Suggestion[], left?: string, right?: string) {
    const a = options.find((s) => s.championKey === left);
    const b = options.find((s) => s.championKey === right);
    const first = a ?? options.find((s) => s !== b) ?? b;
    if (!first) return;
    const second = b && b !== first ? b : options.find((s) => s !== first);
    if (!second || first.role !== second.role || first.championKey === second.championKey) return;
    return [first, second] as const;
}

/** Additive rating points, distinct from the nonlinear win probability.
 * Never explain a difference of two means over different sets of roles. */
export function compareChoices(a: Suggestion, b: Suggestion) {
    const paired = pairedGap(a, b);
    if (!paired || a.championKey === b.championKey || !a.effects || !b.effects) return;
    const right = new Map(b.effects.filter((e) => e.weight > 0).map((e) => [e.scenario, e]));
    const delta = { champion: 0, duo: 0, matchup: 0 };
    let mass = 0;
    for (const x of a.effects) {
        if (x.weight <= 0) continue;
        const y = right.get(x.scenario);
        if (!x.terms || !y?.terms || x.weight !== y.weight) return;
        right.delete(x.scenario);
        mass += x.weight;
        delta.champion += x.weight * (x.terms.champion - y.terms.champion);
        delta.duo += x.weight * (x.terms.duo - y.terms.duo);
        delta.matchup += x.weight * (x.terms.matchup - y.terms.matchup);
    }
    if (!mass || right.size) return;
    return {
        gap: (a.draftResult.winrate - b.draftResult.winrate) * 100,
        close: Math.abs(paired.gap) <= 2 * paired.error,
        champion: delta.champion / mass,
        duo: delta.duo / mass,
        matchup: delta.matchup / mass,
    };
}
