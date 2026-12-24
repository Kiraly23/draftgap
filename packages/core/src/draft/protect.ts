import type { Dataset } from "../models/dataset/Dataset";
import type { Role } from "../models/Role";
import type { AnalyzeDraftConfig } from "./analysis";
import { pickExposure } from "./robustness";
import type { WeightedTeamComp } from "./team-comp";

/** Counters weighed one by one: past these, a ban saves next to nothing. */
const WEIGHED = 8;
/** How many protective bans are told. */
export const PROTECTIVE = 3;

export type ProtectiveBan = {
    championKey: string;
    /** Rating the pick gains on average once it is banned. */
    saved: number;
};

/**
 * The bans that protect one planned pick, whatever they are worth to the team:
 * what its lane matchups gain on average once a counter is out and the others
 * share its picks. Only losses beyond twice their error count, as for the
 * replies to fear. The champion's own strength is left out: every ban comes
 * before every pick, and your side may end up with it as well as theirs.
 */
export function protectiveBans(
    fullDataset: Dataset,
    championKey: string,
    role: Role,
    allyComps: WeightedTeamComp[],
    enemyComps: WeightedTeamComp[],
    config: AnalyzeDraftConfig,
    unavailable: Iterable<string> = [],
    /** What your side may play: never proposed. */
    keep: ReadonlySet<string> = new Set(),
): ProtectiveBan[] {
    const taken = [...unavailable];
    const exposure = (banned: string[], limit?: number) =>
        pickExposure(
            fullDataset,
            championKey,
            role,
            allyComps,
            enemyComps,
            config,
            [...taken, ...banned],
            limit,
        );
    const now = exposure([], Infinity);
    if (!now) return [];
    return now.feared
        .filter((f) => !keep.has(f.championKey))
        .slice(0, WEIGHED)
        .map((f) => ({
            championKey: f.championKey,
            saved: exposure([f.championKey])!.expected - now.expected,
        }))
        .filter((b) => b.saved > 0)
        .sort((a, b) => b.saved - a.saved)
        .slice(0, PROTECTIVE);
}
