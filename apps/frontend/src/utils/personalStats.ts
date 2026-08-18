import { Role } from "@draftgap/core/src/models/Role";
import {
    PersonalRecord,
    PersonalStats,
    personalStatsKey,
} from "@draftgap/core/src/draft/personal-stats";

/** A single game of yours, reduced to what the analysis needs. */
export type PersonalGame = {
    championKey: string;
    role: Role | undefined;
    win: boolean;
};

/** Ranked solo/duo and flex — normal games say little about drafting. */
export const RANKED_QUEUE_IDS = [420, 440];

/**
 * The LCU reports a lane and a role separately; bottom lane is only split into
 * carry and support by the second field.
 */
export function roleFromLcuTimeline(
    lane: string | undefined,
    role: string | undefined,
): Role | undefined {
    switch (lane?.toUpperCase()) {
        case "TOP":
            return Role.Top;
        case "JUNGLE":
            return Role.Jungle;
        case "MIDDLE":
        case "MID":
            return Role.Middle;
        case "BOTTOM":
        case "BOT":
            return role?.toUpperCase() === "DUO_SUPPORT"
                ? Role.Support
                : Role.Bottom;
        default:
            return undefined;
    }
}

const addGame = (record: PersonalRecord | undefined, win: boolean) => ({
    games: (record?.games ?? 0) + 1,
    wins: (record?.wins ?? 0) + (win ? 1 : 0),
});

/**
 * Fold a list of your games into the record the analysis consumes.
 *
 * Games whose role could not be determined still count towards the overall
 * baseline — they say something about your general level — but cannot be
 * attributed to a champion/role pair.
 */
export function aggregatePersonalGames(
    games: PersonalGame[],
): Omit<PersonalStats, "priorGames"> {
    let overall: PersonalRecord = { games: 0, wins: 0 };
    const byChampionRole: Record<string, PersonalRecord> = {};

    for (const game of games) {
        overall = addGame(overall, game.win);
        if (game.role === undefined) continue;

        const key = personalStatsKey(game.championKey, game.role);
        byChampionRole[key] = addGame(byChampionRole[key], game.win);
    }

    return { overall, byChampionRole };
}

export function describePersonalStats(
    stats: Omit<PersonalStats, "priorGames">,
) {
    const championCount = Object.keys(stats.byChampionRole).length;
    if (stats.overall.games === 0) return "No games recorded";

    const winrate = (stats.overall.wins / stats.overall.games) * 100;
    return `${stats.overall.games} games, ${winrate.toFixed(1)}% winrate, across ${championCount} champion/role pairs`;
}
