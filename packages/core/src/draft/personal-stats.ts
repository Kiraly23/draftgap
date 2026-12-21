import { Role } from "../models/Role";
import { winrateToRating } from "../rating/ratings";
import { ratingStandardError } from "../rating/uncertainty";

export type PersonalRecord = { games: number; wins: number };

/**
 * Your own results, used to answer "how do *I* do on this champion" rather than
 * "how does the average player who picks it do".
 */
export type PersonalStats = {
    /**
     * Games of personal history needed before your own record outweighs your
     * baseline. Low values trust a handful of games; high values barely move.
     */
    priorGames: number;
    /** Your overall record, the baseline each champion is compared against. */
    overall: PersonalRecord;
    /** Your record keyed by `${championKey}:${role}`. */
    byChampionRole: Record<string, PersonalRecord>;
};

export const personalStatsKey = (championKey: string, role: Role) =>
    `${championKey}:${role}`;

/**
 * How much better or worse you are on a champion than on your own average, in
 * rating points.
 *
 * Comparing your winrate on a champion against your overall winrate — rather
 * than against the global winrate — keeps your rank and general skill out of
 * the adjustment: what is left is your edge on that specific champion. With no
 * personal games the estimate collapses to your baseline and the adjustment is
 * exactly zero, so the global analysis is untouched.
 */
export function personalRatingAdjustment(
    personalStats: PersonalStats | undefined,
    championKey: string,
    role: Role,
): { rating: number; ratingStdError: number } {
    const none = { rating: 0, ratingStdError: 0 };
    if (!personalStats) return none;

    const { overall, priorGames } = personalStats;
    // With only wins or only losses there is no within-player contrast.
    if (
        !Number.isFinite(overall.games) || !Number.isFinite(overall.wins) ||
        !Number.isFinite(priorGames) || priorGames <= 0 ||
        overall.wins <= 0 || overall.wins >= overall.games
    ) return none;

    const record = personalStats.byChampionRole[
        personalStatsKey(championKey, role)
    ] ?? { games: 0, wins: 0 };
    if (
        !Number.isFinite(record.games) || !Number.isFinite(record.wins) ||
        record.games <= 0 || record.wins < 0 || record.wins > record.games
    ) return none;

    const baselineWinrate = overall.wins / overall.games;
    const shrunkWinrate =
        (record.wins + priorGames * baselineWinrate) /
        (record.games + priorGames);

    return {
        rating:
            winrateToRating(shrunkWinrate) - winrateToRating(baselineWinrate),
        ratingStdError: ratingStandardError(
            record.games,
            priorGames,
            shrunkWinrate,
        ),
    };
}
