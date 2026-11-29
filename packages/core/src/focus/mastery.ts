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
    /** The enemy in your role. Undefined when the client could not tell. */
    opponentKey?: string;
    /** In the bottom lane, the enemy in the other bottom role. */
    laneMateKey?: string;
    /** In the bottom lane, your ally in the other bottom role. */
    partnerKey?: string;
    /** Your lead over the enemy in your role at 15 minutes. */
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

/** What the lane level is judged on. */
export type LaneMetric = "xp" | "cs";

/**
 * XP for a solo lane, creeps for an ADC.
 *
 * Across top-lane matchups the XP lead at 15 tracked the result best (r = 0.44,
 * against 0.26 for gold and 0.10 for creeps). In the bottom lane XP is split
 * with the support and moves with deaths on both sides, while the creeps an
 * ADC takes are its own doing — the skill the role is learned on. That is a
 * reasoned choice, not a measured one: the per-matchup data that would test it
 * is no longer available.
 */
export function laneMetricFor(role: Role): LaneMetric {
    return role === Role.Bottom ? "cs" : "xp";
}

type Coverage = {
    /** Share of the opponents met, weighted by how often they come up. */
    share: number;
    faced: number;
    total: number;
    /** The opponents still to meet, the most common first. */
    missing: { championKey: string; share: number }[];
};

export type FocusMastery = {
    /** Mean of whichever components could be measured, from 0 to 1. */
    rate: number;
    volume: { games: number; target: number; share: number };
    /**
     * The opponents in your role. In the bottom lane, its share is the mean of
     * those and of the other bottom role's, kept apart in `laneMates`.
     */
    coverage: Coverage & { laneMates?: Coverage };
    /** Absent until a game has the lane at 15 minutes. */
    level?: {
        metric: LaneMetric;
        /**
         * "benchmark" when judged against the average player in that matchup,
         * "opponent" when only against the opponent in front of you.
         */
        reference: "benchmark" | "opponent";
        /** Share of games at or above the reference. */
        share: number;
        games: number;
        /** How far above (or below) the reference you are, on average. */
        averageMargin: number;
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
 * How often each opponent comes up for the focus champion, as a share of its
 * games against that role. This is what coverage is weighed by: meeting Darius
 * matters more than meeting an opponent seen twice a month.
 *
 * `opponentRole` defaults to the focus's own; in the bottom lane it is also
 * asked for the other bottom role.
 */
export function laneOpponentShares(
    dataset: Dataset,
    focus: FocusChampion,
    opponentRole: Role = focus.role,
): Record<string, number> {
    const cells =
        dataset.championData[focus.championKey]?.statsByRole[focus.role]
            ?.matchup[opponentRole] ?? {};

    const total = Object.values(cells).reduce((sum, c) => sum + c.games, 0);
    if (total <= 0) return {};

    return Object.fromEntries(
        Object.entries(cells)
            .map(([key, cell]) => [key, cell.games / total] as const)
            .filter(([, share]) => share >= MIN_OPPONENT_SHARE),
    );
}

function coverageOf(
    faced: Set<string>,
    shares: Record<string, number>,
): Coverage {
    const opponents = Object.entries(shares);
    const totalShare = opponents.reduce((sum, [, share]) => sum + share, 0);
    const met = opponents.filter(([key]) => faced.has(key));

    return {
        share:
            totalShare > 0
                ? met.reduce((sum, [, share]) => sum + share, 0) / totalShare
                : 0,
        faced: met.length,
        total: opponents.length,
        missing: opponents
            .filter(([key]) => !faced.has(key))
            .sort(([, a], [, b]) => b - a)
            .map(([championKey, share]) => ({ championKey, share })),
    };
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
 *   come up — learning the bad matchups is part of the point. In the bottom
 *   lane, the enemy supports count as much as the enemy ADCs.
 * - level: how often your lane holds up at 15 minutes, on the metric of your
 *   role. Against the average player in that matchup when that benchmark is
 *   available; otherwise against the opponent in front of you, a lower bar
 *   that ignores how hard the matchup is, but needs nothing from outside.
 */
export function computeFocusMastery(
    games: FocusGame[],
    opponentShares: Record<string, number>,
    benchmark: LaneBenchmark | undefined,
    {
        targetGames = 65,
        metric = "xp",
        laneMateShares,
    }: {
        targetGames?: number;
        metric?: LaneMetric;
        /** For the bottom lane: how often each enemy of the other role comes up. */
        laneMateShares?: Record<string, number>;
    } = {},
): FocusMastery {
    const volume = {
        games: games.length,
        target: targetGames,
        share: targetGames > 0 ? Math.min(games.length / targetGames, 1) : 0,
    };

    const facedOf = (pick: (g: FocusGame) => string | undefined) =>
        new Set(games.flatMap((g) => pick(g) ?? []));

    const primary = coverageOf(
        facedOf((g) => g.opponentKey),
        opponentShares,
    );
    const laneMates = laneMateShares
        ? coverageOf(
              facedOf((g) => g.laneMateKey),
              laneMateShares,
          )
        : undefined;
    const coverage = {
        ...primary,
        share: laneMates ? (primary.share + laneMates.share) / 2 : primary.share,
        laneMates,
    };

    const level = laneLevel(games, benchmark, metric);

    const components = [volume.share, coverage.share];
    if (level) components.push(level.share);

    return {
        rate: components.reduce((a, b) => a + b, 0) / components.length,
        volume,
        coverage,
        level,
    };
}

function laneLevel(
    games: FocusGame[],
    benchmark: LaneBenchmark | undefined,
    metric: LaneMetric,
): FocusMastery["level"] {
    let atLevel = 0;
    let counted = 0;
    let margin = 0;

    for (const game of games) {
        if (!game.at15) continue;

        let reference = 0;
        if (benchmark) {
            const matchup = game.opponentKey
                ? benchmark.byOpponent[game.opponentKey]
                : undefined;
            reference = (
                matchup && matchup.games >= MIN_BENCHMARK_GAMES
                    ? matchup
                    : benchmark.overall
            )[metric];
        }

        counted++;
        if (game.at15[metric] >= reference) atLevel++;
        margin += game.at15[metric] - reference;
    }

    if (counted === 0) return undefined;

    return {
        metric,
        reference: benchmark ? "benchmark" : "opponent",
        share: atLevel / counted,
        games: counted,
        averageMargin: margin / counted,
    };
}
