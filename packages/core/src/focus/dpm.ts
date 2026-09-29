import { Role } from "../models/Role";
import { LaneBenchmark } from "./mastery";

/** How dpm.lol names the roles, in its lane parameter and its matchup keys. */
export const DPM_LANE_BY_ROLE: Record<Role, string> = {
    [Role.Top]: "top",
    [Role.Jungle]: "jungle",
    [Role.Middle]: "middle",
    [Role.Bottom]: "bottom",
    [Role.Support]: "utility",
};

type DpmMatchup = {
    championName?: string;
    count?: number;
    goldDiffAt15?: number | null;
    xpDiffAt15?: number | null;
    csDiffAt15?: number | null;
    firstToHitLevel2?: number | null;
};

/** The slice of dpm.lol's build endpoint the lane benchmark reads. */
export type DpmBuild = {
    goldDiffAt15?: number | null;
    xpDiffAt15?: number | null;
    csDiffAt15?: number | null;
    enemyMatchups?: Record<string, DpmMatchup[] | undefined>;
};

/**
 * dpm.lol is the one source we have found that publishes the lane at 15
 * minutes per matchup; lolalytics only has winrates there. It names champions
 * by their Data Dragon id ("MonkeyKing", "KSante"), the same id our dataset
 * carries, so `keyById` resolves them.
 *
 * Returns undefined when the champion has no lane figures at all, which is what
 * a patch a few hours old looks like.
 */
export function laneBenchmarkFromDpm(
    build: DpmBuild,
    role: Role,
    keyById: (id: string) => string | undefined,
): LaneBenchmark | undefined {
    if (
        build.goldDiffAt15 == null ||
        build.xpDiffAt15 == null ||
        build.csDiffAt15 == null
    ) {
        return undefined;
    }

    const byOpponent: LaneBenchmark["byOpponent"] = {};
    let games = 0;
    const lane = DPM_LANE_BY_ROLE[role].toUpperCase();

    for (const matchup of build.enemyMatchups?.[lane] ?? []) {
        games += matchup.count ?? 0;

        const key = matchup.championName
            ? keyById(matchup.championName)
            : undefined;
        if (
            !key ||
            matchup.goldDiffAt15 == null ||
            matchup.xpDiffAt15 == null ||
            matchup.csDiffAt15 == null
        ) {
            continue;
        }

        byOpponent[key] = {
            gold: matchup.goldDiffAt15,
            xp: matchup.xpDiffAt15,
            cs: matchup.csDiffAt15,
            games: matchup.count ?? 0,
            firstToLevel2: matchup.firstToHitLevel2 ?? undefined,
        };
    }

    return {
        overall: {
            gold: build.goldDiffAt15,
            xp: build.xpDiffAt15,
            cs: build.csDiffAt15,
        },
        byOpponent,
        games,
    };
}

/**
 * dpm.lol names a patch by its first two numbers. A patch released a few hours
 * ago has almost no games, so the previous one is the fallback.
 */
export function dpmPatches(version: string): string[] {
    const [major, minor] = version.split(".").map(Number);
    if (!Number.isFinite(major) || !Number.isFinite(minor)) return [];

    const current = `${major}.${minor}`;
    return minor > 1 ? [current, `${major}.${minor - 1}`] : [current];
}
