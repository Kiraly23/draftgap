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
    /** Your own lane up to 15 minutes. Absent without a timeline. */
    early?: EarlyLane;
    /**
     * Which version of the parsing produced the game, to read the older ones
     * again when a field is added. Absent on the first version.
     */
    version?: number;
};

/** Up to 15 minutes, or the end of a game that stopped before. */
export type EarlyLane = {
    deaths: number;
    /** Kills and assists. */
    takedowns: number;
};

/** Bumped whenever a game logged before would be missing a field. */
export const FOCUS_GAME_VERSION = 2;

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
    /** Absent until a game on the champion has the lane at 15 minutes. */
    level?: {
        metric: LaneMetric;
        /**
         * "benchmark" when judged against the average player in that matchup,
         * "opponent" when only against the opponent in front of you.
         */
        reference: "benchmark" | "opponent";
        /** Chance that your true margin is above the reference: the score. */
        share: number;
        /** Games on this champion with the lane at 15 minutes. */
        games: number;
        /**
         * Your margin over the reference on this champion, its games pulled
         * toward what you do on the role's other champions.
         */
        margin: number;
        /** One standard error either side of `margin`. */
        spread: number;
        /** The plain mean over this champion's games. */
        rawMargin: number;
        /** What the estimate starts from: your other champions in the role. */
        prior: { margin: number; games: number };
    };
    /** Deaths before 15 minutes, estimated the same way. Not in the rate. */
    deaths?: {
        perGame: number;
        rawPerGame: number;
        games: number;
        prior?: { perGame: number; games: number };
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
 * How many games your other champions in the role are worth in a champion's
 * estimate. A lane at 15 minutes swings by about 20 creeps from one game to the
 * next, so one or two games say little: until a champion has a handful of its
 * own, it is assumed to be played like the others. Past that, its own games
 * take over.
 */
export const PRIOR_GAMES = 5;

/**
 * How much one game's margin varies around the player's true level, used
 * until there are enough games to measure it. On 25 bottom-lane games of one
 * player, the creep margin at 15 minutes varied by 19 and the XP margin, the
 * solo lanes' metric, by about 700.
 */
const DEFAULT_GAME_SPREAD: Record<LaneMetric, number> = { cs: 19, xp: 700 };

/** Below this many games in the role, their spread is too rough to use. */
const MIN_SPREAD_GAMES = 8;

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
 * - level: the chance that your lane holds up at 15 minutes on the metric of
 *   your role. Against the average player in that matchup when that benchmark
 *   is available; otherwise against the opponent in front of you, a lower bar
 *   that ignores how hard the matchup is, but needs nothing from outside.
 *
 * A pool is rarely played evenly: on 25 games, one ADC had played 15
 * champions, none more than three times. Judged on its own games alone, a
 * champion went from 0% to 100% on a margin of two creeps. So the level is an
 * estimate that starts from the role's other champions (`roleGames`) and
 * moves toward the champion's own games as they come, with its margin of
 * error, rather than a share of games won.
 */
export function computeFocusMastery(
    games: FocusGame[],
    opponentShares: Record<string, number>,
    benchmark: LaneBenchmark | undefined,
    {
        targetGames = 65,
        metric = "xp",
        laneMateShares,
        roleGames = [],
    }: {
        targetGames?: number;
        metric?: LaneMetric;
        /** For the bottom lane: how often each enemy of the other role comes up. */
        laneMateShares?: Record<string, number>;
        /**
         * Your games in the role on any champion. Those on other champions
         * are what this one's estimate starts from.
         */
        roleGames?: FocusGame[];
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
        share: laneMates
            ? (primary.share + laneMates.share) / 2
            : primary.share,
        laneMates,
    };

    // The rest of the pool in the role: other champions only, so that what is
    // shown as "your other champions" is that
    const own = new Set(games.map((g) => g.gameId));
    const others = roleGames.filter(
        (g) =>
            !own.has(g.gameId) &&
            g.role === games[0]?.role &&
            g.championKey !== games[0]?.championKey,
    );
    const level = laneLevel(games, others, benchmark, metric);
    const deaths = earlyDeaths(games, others);

    const components = [volume.share, coverage.share];
    if (level) components.push(level.share);

    return {
        rate: components.reduce((a, b) => a + b, 0) / components.length,
        volume,
        coverage,
        level,
        deaths,
    };
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

/**
 * The mean of `values`, with `prior` counted as `PRIOR_GAMES` more games: a
 * normal estimate with a normal prior, the prior being worth that many games.
 */
function shrunkMean(values: number[], prior: number) {
    return (sum(values) + PRIOR_GAMES * prior) / (values.length + PRIOR_GAMES);
}

/** The chance that a normal variable of this mean and spread is above 0. */
export function chanceAboveZero(mean: number, spread: number) {
    if (spread <= 0) return mean > 0 ? 1 : mean < 0 ? 0 : 0.5;
    return normalCdf(mean / spread);
}

/** Abramowitz and Stegun 7.1.26, within 1.5e-7 everywhere. */
function normalCdf(z: number) {
    const x = Math.abs(z) / Math.SQRT2;
    const t = 1 / (1 + 0.3275911 * x);
    const poly =
        t *
        (0.254829592 +
            t *
                (-0.284496736 +
                    t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
    const erf = 1 - poly * Math.exp(-x * x);
    return z >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}

/** Each game's margin over its reference, for the games with the lane at 15. */
function laneMargins(
    games: FocusGame[],
    benchmark: LaneBenchmark | undefined,
    metric: LaneMetric,
) {
    return games.flatMap((game) => {
        if (!game.at15) return [];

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
        return [game.at15[metric] - reference];
    });
}

function laneLevel(
    games: FocusGame[],
    others: FocusGame[],
    benchmark: LaneBenchmark | undefined,
    metric: LaneMetric,
): FocusMastery["level"] {
    const own = laneMargins(games, benchmark, metric);
    if (own.length === 0) return undefined;
    // A benchmark is the focus champion's: the other champions' games cannot
    // be measured against it, so they only set the prior against the
    // opponent, and with a benchmark the prior is its average player
    const rest = benchmark ? [] : laneMargins(others, undefined, metric);

    // The other champions' mean is itself pulled toward the reference, so a
    // role played twice does not set the bar for everything after
    const prior = rest.length ? shrunkMean(rest, 0) : 0;
    const margin = shrunkMean(own, prior);

    // How much one game varies does not depend on the reference: it is read
    // from every game of the role, against the opponent
    const all = [
        ...laneMargins(games, undefined, metric),
        ...laneMargins(others, undefined, metric),
    ];
    let gameSpread = DEFAULT_GAME_SPREAD[metric];
    if (all.length >= MIN_SPREAD_GAMES) {
        const mean = sum(all) / all.length;
        gameSpread = Math.sqrt(
            sum(all.map((m) => (m - mean) ** 2)) / (all.length - 1),
        );
    }
    const spread = gameSpread / Math.sqrt(own.length + PRIOR_GAMES);

    return {
        metric,
        reference: benchmark ? "benchmark" : "opponent",
        share: chanceAboveZero(margin, spread),
        games: own.length,
        margin,
        spread,
        rawMargin: sum(own) / own.length,
        prior: { margin: prior, games: rest.length },
    };
}

function earlyDeaths(
    games: FocusGame[],
    others: FocusGame[],
): FocusMastery["deaths"] {
    const deathsOf = (list: FocusGame[]) =>
        list.flatMap((g) => (g.early ? [g.early.deaths] : []));

    const own = deathsOf(games);
    if (own.length === 0) return undefined;
    const rest = deathsOf(others);
    const rawPerGame = sum(own) / own.length;

    if (rest.length === 0) {
        return { perGame: rawPerGame, rawPerGame, games: own.length };
    }
    const prior = sum(rest) / rest.length;
    return {
        perGame: shrunkMean(own, prior),
        rawPerGame,
        games: own.length,
        prior: { perGame: prior, games: rest.length },
    };
}
