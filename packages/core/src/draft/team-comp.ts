import { Role } from "../models/Role";

/** A possible role assignment for a team, with the probability it is the real one. */
export type WeightedTeamComp = {
    comp: Map<Role, string>;
    probability: number;
};

/**
 * Flex picks make role assignment ambiguous: Swain is support 47% of the time,
 * bot 25%, mid 14%, top 14%. Analysing only the most likely assignment silently
 * commits to one hypothesis. Keeping the top few and averaging over them is
 * closer to what we actually know.
 *
 * Comps are truncated once they cover `cumulativeProbability` of the mass, and
 * never exceed `max` — the cost of the analysis is quadratic in this number
 * (ally comps x enemy comps).
 */
export function topTeamComps(
    teamComps: [Map<Role, string>, number][],
    { max = 3, cumulativeProbability = 0.9 } = {},
): WeightedTeamComp[] {
    if (teamComps.length === 0) return [];

    const sorted = [...teamComps].sort(([, a], [, b]) => b - a);
    const total = sorted.reduce((sum, [, p]) => sum + p, 0);
    if (total <= 0) {
        return [{ comp: sorted[0][0], probability: 1 }];
    }

    const kept: WeightedTeamComp[] = [];
    let covered = 0;
    for (const [comp, probability] of sorted) {
        kept.push({ comp, probability: probability / total });
        covered += probability / total;
        if (kept.length >= max || covered >= cumulativeProbability) break;
    }

    // Renormalise so the kept comps sum to 1
    const keptTotal = kept.reduce((sum, c) => sum + c.probability, 0);
    return kept.map((c) => ({ ...c, probability: c.probability / keptTotal }));
}

export function singleTeamComp(comp: Map<Role, string>): WeightedTeamComp[] {
    return [{ comp, probability: 1 }];
}
