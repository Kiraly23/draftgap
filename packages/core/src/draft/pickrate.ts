import { Dataset } from "../models/dataset/Dataset";
import { Role, ROLES } from "../models/Role";

/**
 * How often each champion is picked in each role: its games there over the
 * games played in that role, counting both teams, so a pickrate reads the way
 * the stats sites print it.
 *
 * Used to keep niche picks out of the suggestions, not to rate them. Measured
 * in October 2026, popularity says nothing about a pick's winrate that its own
 * games do not already say (as a prior it is worth about 100 games). What it
 * does say is who plays it: a pick almost nobody makes in a role is made by
 * the few who chose it on purpose, and its winrate is theirs.
 */
export function rolePickrates(dataset: Dataset) {
    const champions = Object.values(dataset.championData);
    const matchesByRole = new Map(
        ROLES.map((role) => [
            role,
            champions.reduce(
                (sum, c) => sum + (c.statsByRole[role]?.games ?? 0),
                0,
            ) / 2,
        ]),
    );

    return (championKey: string, role: Role) => {
        const matches = matchesByRole.get(role) ?? 0;
        if (matches <= 0) return 0;
        const games =
            dataset.championData[championKey]?.statsByRole[role]?.games ?? 0;
        return games / matches;
    };
}
