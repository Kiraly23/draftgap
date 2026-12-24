import type { PoolPick } from "@draftgap/core/src/draft/bans";
import type { Role } from "@draftgap/core/src/models/Role";

/**
 * What you may play in your role, and how likely: your stated pick alone when
 * there is one, else the pool you chose, and the champions played in duo,
 * focused and marked as favourites.
 */
export function banPool(options: {
    role: Role;
    stated?: PoolPick;
    /** The champions of the pool in use in this role. */
    chosen: string[];
    /** One entry for each game, focus and favourite. */
    seen: { championKey: string; role?: Role }[];
    known: (championKey: string) => boolean;
}): PoolPick[] {
    const { role, stated, chosen, seen, known } = options;
    if (stated) return [stated];
    const weights = new Map<string, number>();
    for (const pick of [
        ...chosen.map((championKey) => ({ championKey, role })),
        ...seen,
    ]) {
        if (pick.role !== role || !known(pick.championKey)) continue;
        weights.set(
            pick.championKey,
            (weights.get(pick.championKey) ?? 0) + 1,
        );
    }
    return [...weights].map(([championKey, weight]) => ({
        championKey,
        role,
        weight,
    }));
}

/**
 * Champions no ban may take from your side. The pool you chose stays in it
 * once you state a pick: that pick can still be banned or taken.
 */
export const keptFromBans = (options: {
    pools: PoolPick[][];
    chosen: string[];
    /** Hovered by your team, or advised to you. */
    wanted: (string | undefined)[];
}) =>
    new Set([
        ...options.pools.flat().map((p) => p.championKey),
        ...options.chosen,
        ...options.wanted.flatMap((key) => (key ? [key] : [])),
    ]);
