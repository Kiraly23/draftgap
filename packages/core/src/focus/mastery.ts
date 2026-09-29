import { Dataset } from "../models/dataset/Dataset";
import { Role } from "../models/Role";
import { FocusChampion } from "./focus-analysis";

export type LaneLead = { gold: number; xp: number; cs: number };

/** One of your games on the focus champion, as far as the client can tell. */
export type FocusGame = {
    gameId: number;
    championKey: string;
    role: Role;
    /** Epoch milliseconds. */
    playedAt: number;
    win: boolean;
    /** Undefined when the client did not say who was in the lane. */
    opponentKey?: string;
    /** Your lead over the lane opponent at 15 minutes. */
    at15?: LaneLead;
};

/** What the average player of the champion manages in lane at 15 minutes. */
export type LaneBenchmark = {
    overall: LaneLead;
    byOpponent: Record<
        string,
        LaneLead & { games: number; firstToLevel2?: number }
    >;
    /** Games behind the figures, to tell a thin patch from a full one. */
    games: number;
};

export type FocusMastery = {
    /** Mean of whichever components could be measured, from 0 to 1. */
    rate: number;
    volume: { games: number; target: number; share: number };
    coverage: {
        /** Share of the lane opponents met, weighted by how often they come up. */
        share: number;
        faced: number;
        total: number;
        /** The opponents still to meet, the most common first. */
        missing: { championKey: string; share: number }[];
    };
    /** Absent until a game with lane data can be compared to a benchmark. */
    level?: {
        /** Share of games where your XP lead at 15 matched the average player's. */
        share: number;
        games: number;
        /** How far above (or below) the benchmark your XP lead is, on average. */
        averageXpMargin: number;
        averageCsMargin: number;
    };
};

/**
 * An opponent met less than once every 200 games is not something a focus can
 * plan around; counting it would only add a long tail no one ever covers.
 */
const MIN_OPPONENT_SHARE = 0.005;

/**
 * Below this, a per-opponent benchmark is too thin to judge a single game
 * against, and the champion's overall figure is used instead.
 */
export const MIN_BENCHMARK_GAMES = 200;

/**
 * How often each lane opponent comes up for the focus champion, as a share of
 * its lane games. This is what coverage is weighed by: meeting Darius matters
 * more than meeting an opponent seen twice a month.
 */
export function laneOpponentShares(
    dataset: Dataset,
    focus: FocusChampion,
): Record<string, number> {
    const cells =
        dataset.championData[focus.championKey]?.statsByRole[focus.role]
            ?.matchup[focus.role] ?? {};

    const total = Object.values(cells).reduce((sum, c) => sum + c.games, 0);
    if (total <= 0) return {};

    return Object.fromEntries(
        Object.entries(cells)
            .map(([key, cell]) => [key, cell.games / total] as const)
            .filter(([, share]) => share >= MIN_OPPONENT_SHARE),
    );
}

/**
 * How far along you are in learning one champion, from your own games since the
 * focus began — deliberately not Riot's mastery points, which count every
 * ARAM and every season you played it without trying to learn it.
 *
 * Three components, each from 0 to 1, averaged over those that can be measured:
 *
 * - volume: games played against a target you set
 * - coverage: the lane opponents you have faced, weighted by how often they
 *   come up — learning the bad matchups is part of the point
 * - level: how often your lane holds up to the average player of the champion,
 *   in that same matchup when there is enough data for it
 *
 * The lane level is judged on the XP lead at 15 rather than gold or CS: across
 * matchups it is the one that tracks the result best (measured at r = 0.44
 * against 0.26 for gold and 0.10 for CS), and it is not skewed by who happened
 * to take a kill.
 */
export function computeFocusMastery(
    games: FocusGame[],
    opponentShares: Record<string, number>,
    benchmark: LaneBenchmark | undefined,
    { targetGames = 65 }: { targetGames?: number } = {},
): FocusMastery {
    const volume = {
        games: games.length,
        target: targetGames,
        share: targetGames > 0 ? Math.min(games.length / targetGames, 1) : 0,
    };

    const faced = new Set(
        games.flatMap((g) => (g.opponentKey ? [g.opponentKey] : [])),
    );
    const opponents = Object.entries(opponentShares);
    const totalShare = opponents.reduce((sum, [, share]) => sum + share, 0);
    const coverage = {
        share:
            totalShare > 0
                ? opponents
                      .filter(([key]) => faced.has(key))
                      .reduce((sum, [, share]) => sum + share, 0) / totalShare
                : 0,
        faced: opponents.filter(([key]) => faced.has(key)).length,
        total: opponents.length,
        missing: opponents
            .filter(([key]) => !faced.has(key))
            .sort(([, a], [, b]) => b - a)
            .map(([championKey, share]) => ({ championKey, share })),
    };

    const level = benchmark ? laneLevel(games, benchmark) : undefined;

    const components = [volume.share, coverage.share];
    if (level) components.push(level.share);

    return {
        rate: components.reduce((a, b) => a + b, 0) / components.length,
        volume,
        coverage,
        level,
    };
}

function laneLevel(games: FocusGame[], benchmark: LaneBenchmark) {
    let atLevel = 0;
    let counted = 0;
    let xpMargin = 0;
    let csMargin = 0;

    for (const game of games) {
        if (!game.at15) continue;

        const matchup = game.opponentKey
            ? benchmark.byOpponent[game.opponentKey]
            : undefined;
        const reference =
            matchup && matchup.games >= MIN_BENCHMARK_GAMES
                ? matchup
                : benchmark.overall;

        counted++;
        if (game.at15.xp >= reference.xp) atLevel++;
        xpMargin += game.at15.xp - reference.xp;
        csMargin += game.at15.cs - reference.cs;
    }

    if (counted === 0) return undefined;

    return {
        share: atLevel / counted,
        games: counted,
        averageXpMargin: xpMargin / counted,
        averageCsMargin: csMargin / counted,
    };
}
