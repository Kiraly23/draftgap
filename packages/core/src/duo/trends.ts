import { DuoGameAnalysis, LANE_END_SECONDS, LANE_LEAD } from "./game-analysis";

/** Below this many games read, no trend is shown at all. */
export const MIN_TREND_GAMES = 5;
/** Games each side needs: one game alone on a side is not a record. */
export const MIN_SIDE_GAMES = 2;
/**
 * Games on the side to avoid before it can be the one to work on: two
 * unlucky games are not a habit.
 */
export const MIN_FOCUS_GAMES = 3;
/** The least gain in win rate, once shrunk, worth a week's theme. */
export const MIN_FOCUS_GAIN = 0.15;

export type TrendKey =
    | "lane"
    | "earlyDeaths"
    | "ganked"
    | "ganking"
    | "jungleLead"
    | "partnerDeaths"
    | "dragons"
    | "controlWards";

export type WinLoss = { wins: number; games: number };

export type Trend = {
    key: TrendKey;
    /** Whether you want it to happen: a lane won, not a death. */
    wanted: boolean;
    /** The games where it happened, and the others it could be read on. */
    with: WinLoss;
    without: WinLoss;
    /**
     * How much more often you win on the wanted side, both win rates pulled
     * toward even by one game of each result.
     */
    gain: number;
    /**
     * The gain weighed by how often the side to avoid comes up: the win
     * rate there is to be had by fixing it.
     */
    impact: number;
};

type Rule = {
    key: TrendKey;
    wanted: boolean;
    /** Undefined when the game cannot tell: left out of both sides. */
    test: (a: DuoGameAnalysis) => boolean | undefined;
};

const laneGold = (a: DuoGameAnalysis["me"]) => (a.at15 ?? a.at10)?.gold;
const deathsInLane = (a: DuoGameAnalysis["me"]) =>
    a.deathReads.filter((d) => d.at < LANE_END_SECONDS).length;

const RULES: Rule[] = [
    {
        key: "lane",
        wanted: true,
        test: (a) => {
            const gold = laneGold(a.me);
            return gold === undefined ? undefined : gold >= LANE_LEAD;
        },
    },
    {
        key: "earlyDeaths",
        wanted: false,
        test: (a) => deathsInLane(a.me) >= 2,
    },
    { key: "ganked", wanted: false, test: (a) => a.gankedKills >= 1 },
    { key: "ganking", wanted: true, test: (a) => a.gankKills >= 1 },
    {
        key: "jungleLead",
        wanted: true,
        test: (a) => {
            const gold = laneGold(a.partner);
            return gold === undefined ? undefined : gold >= LANE_LEAD;
        },
    },
    {
        key: "partnerDeaths",
        wanted: false,
        test: (a) => deathsInLane(a.partner) >= 2,
    },
    {
        key: "dragons",
        wanted: true,
        test: (a) => a.objectives.dragons.ours > a.objectives.dragons.theirs,
    },
    { key: "controlWards", wanted: true, test: (a) => a.me.controlWards >= 2 },
];

/** Wins over games, with one more of each: no side reads as 0% or 100%. */
const shrunk = (r: WinLoss) => (r.wins + 1) / (r.games + 2);

/**
 * What tends to come with your wins and your losses, over the games read:
 * for each habit, your record when it happened and when it did not. The
 * strongest first. A record, not a cause: a lane won can be the effect of a
 * good draft as much as of good play.
 */
export function duoTrends(analyses: DuoGameAnalysis[]): Trend[] {
    if (analyses.length < MIN_TREND_GAMES) return [];

    return RULES.flatMap((rule) => {
        const sides = {
            with: { wins: 0, games: 0 },
            without: { wins: 0, games: 0 },
        };
        for (const a of analyses) {
            const happened = rule.test(a);
            if (happened === undefined) continue;
            const side = sides[happened ? "with" : "without"];
            side.games++;
            if (a.win) side.wins++;
        }
        // A habit (almost) never or always seen says nothing of the result
        if (
            sides.with.games < MIN_SIDE_GAMES ||
            sides.without.games < MIN_SIDE_GAMES
        ) {
            return [];
        }

        const wanted = rule.wanted ? sides.with : sides.without;
        const avoided = rule.wanted ? sides.without : sides.with;
        const gain = shrunk(wanted) - shrunk(avoided);
        const read = sides.with.games + sides.without.games;
        return [
            {
                key: rule.key,
                wanted: rule.wanted,
                ...sides,
                gain,
                impact: gain * (avoided.games / read),
            },
        ];
    }).sort((a, b) => b.impact - a.impact);
}

/** The side of a trend you want to leave behind. */
export const avoidedSide = (trend: Trend) =>
    trend.wanted ? trend.without : trend.with;

/**
 * The one habit to work on: the most win rate to be had, once it comes up
 * often enough to be one and is worth enough to change.
 */
export function focusTrend(trends: Trend[]) {
    return trends.find(
        (t) =>
            avoidedSide(t).games >= MIN_FOCUS_GAMES &&
            t.gain >= MIN_FOCUS_GAIN,
    );
}
