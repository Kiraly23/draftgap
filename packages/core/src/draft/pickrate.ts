import { Dataset } from "../models/dataset/Dataset";
import { Role, ROLES } from "../models/Role";

/**
 * How often each champion is picked in each role: its games there over the
 * games played in that role, counting both teams, so a pickrate reads the way
 * the stats sites print it.
 *
 * Measured in October 2026, popularity says nothing about a pick's winrate
 * that its own games do not already say (as a prior it is worth about 100
 * games). What it does say is who plays it: a pick almost nobody makes in a
 * role is made by the few who chose it on purpose, and its winrate is theirs.
 * That is what the filter and `transferableShare` act on.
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

/**
 * The part of a pick's champion advantage taken to carry over to someone who
 * is not one of its specialists: `pickrate / (pickrate + halfPickrate)`, so
 * half of it at `halfPickrate`, nearly all of it for a pick everyone makes.
 *
 * This is a stance, not a measurement. Who plays a pick cannot be seen in the
 * data: a 53% bottom-lane Karthus may be a strong champion or the few Karthus
 * players who chose it, and nothing tells the two apart. What was measured
 * (November 2026) rules out the other reading: the rare bottom-lane picks are
 * no more matchup-dependent than the common ones, and gain no more from the
 * opponents they are picked into.
 */
export function transferableShare(pickrate: number, halfPickrate: number) {
    if (halfPickrate <= 0) return 1;
    return pickrate / (pickrate + halfPickrate);
}
