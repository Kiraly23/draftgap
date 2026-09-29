import { Dataset } from "../models/dataset/Dataset";
import { Role } from "../models/Role";
import { AnalyzeDraftConfig } from "../draft/analysis";
import { getSuggestions, Suggestion } from "../draft/suggestions";
import {
    championTerm,
    explainSuggestion,
    SuggestionReason,
} from "../draft/explain";
import { analyzeDraftExtra } from "../draft/extra-analysis";
import { ratingToWinrate } from "../rating/ratings";

/** The one champion being learned, in the role it is being learned in. */
export type FocusChampion = { championKey: string; role: Role };

export type FocusSettings = FocusChampion & {
    /**
     * Epoch milliseconds. Only games from here on count: Riot's mastery points
     * already cover every champion ever played, learning or not.
     */
    startedAt: number;
    /** Games that count as a full volume component. */
    targetGames: number;
};

export type FocusPairing = Extract<
    SuggestionReason,
    { kind: "matchup" | "duo" }
>;

export const GAME_LENGTH_BUCKETS = [
    "0-20",
    "20-25",
    "25-30",
    "30-35",
    "35+",
] as const;

export type FocusTiming = {
    /**
     * How far your team leads theirs in each game-length bucket, in winrate
     * points, relative to how each champion does on average. Only the shape
     * matters: it says when the draft wants the game to be played.
     */
    lead: number[];
    /** "early" when the lead fades as the game goes on, "late" when it grows. */
    verdict: "early" | "late" | "neutral";
};

export type DamageMix = { physical: number; magic: number };

export type FocusResistance = {
    /** Share of the lane opponent's damage by type, once they are known. */
    lane?: DamageMix;
    /** Share of the whole enemy team's damage by type. */
    team: DamageMix;
};

export type FocusAnalysis = {
    /** The focus champion as a candidate in this exact draft. */
    suggestion: Suggestion;
    /** Winrate of the focus champion against the lane opponent, head to head. */
    lane?: FocusPairing & { winrate: number };
    /** The other enemies, the most harmful first. */
    threats: FocusPairing[];
    /** Allies, the most helpful first. */
    allies: FocusPairing[];
    timing: FocusTiming;
    resistance?: FocusResistance;
};

/**
 * How a lane plays out, read from two numbers that disagree more often than
 * one would expect: the winrate of the matchup and the gold lead at 15. Across
 * matchups the two correlate at only about 0.2, which is precisely why both
 * are worth showing — a lane you win at 15 can still be a game you lose.
 */
export type LaneVerdict =
    | "lane-lost"
    | "lane-won-game-lost"
    | "lane-won"
    | "hard"
    | "good"
    | "even";

/**
 * Roughly half the spread of the lane gold lead between matchups (a standard
 * deviation of about 540 gold across top laners): past it, the lane is decided.
 */
const DECIDED_LANE_GOLD = 300;
/** About the sampling noise of a matchup with a few thousand games. */
const DECIDED_WINRATE = 0.01;

export function laneVerdict(winrate: number, goldLead?: number): LaneVerdict {
    if (goldLead !== undefined && goldLead <= -DECIDED_LANE_GOLD) {
        return "lane-lost";
    }
    if (goldLead !== undefined && goldLead >= DECIDED_LANE_GOLD) {
        return winrate < 0.5 - DECIDED_WINRATE
            ? "lane-won-game-lost"
            : "lane-won";
    }
    if (winrate < 0.5 - DECIDED_WINRATE) return "hard";
    if (winrate > 0.5 + DECIDED_WINRATE) return "good";
    return "even";
}

/**
 * A swing of this many winrate points between the shortest and longest games is
 * where the timing starts to be worth planning around. Below it, the curve is
 * within what a few hundred games per bucket can resolve.
 */
const TIMING_SWING = 1;

/**
 * Everything about the draft that matters for playing one champion.
 *
 * The draft table answers "what should I pick"; this answers "how do I play the
 * champion I am going to pick anyway". It is the same model, read from the
 * other end: rather than ranking candidates, it pulls apart the terms that
 * involve the focus champion.
 *
 * Works whether or not the focus champion is already locked in: it is taken
 * out of the ally team and evaluated as the candidate for its role. Returns
 * undefined when it cannot be played in this draft — the enemy picked it, or the
 * predicted role assignment gives its role to someone else.
 */
export function analyzeFocus(
    dataset: Dataset,
    fullDataset: Dataset,
    focus: FocusChampion,
    ally: Map<Role, string>,
    enemy: Map<Role, string>,
    config: AnalyzeDraftConfig,
): FocusAnalysis | undefined {
    if (!dataset.championData[focus.championKey]) return undefined;

    const allyWithoutFocus = new Map(
        [...ally].filter(([, key]) => key !== focus.championKey),
    );
    if (allyWithoutFocus.has(focus.role)) return undefined;

    // The focus champion is played regardless of its sample size, so the
    // filter that keeps rare picks out of the suggestions does not apply
    const suggestion = getSuggestions(
        dataset,
        fullDataset,
        allyWithoutFocus,
        enemy,
        { ...config, minGames: 0 },
    ).find(
        (s) => s.championKey === focus.championKey && s.role === focus.role,
    );
    if (!suggestion) return undefined;

    const pairings = explainSuggestion(suggestion, {
        limit: Number.POSITIVE_INFINITY,
    }).filter((reason): reason is FocusPairing => reason.kind !== "champion");

    const laneReason = pairings.find(
        (p) => p.kind === "matchup" && p.otherRole === focus.role,
    );

    const lane = laneReason && {
        ...laneReason,
        winrate: headToHeadWinrate(suggestion, laneReason),
    };

    const threats = pairings
        .filter((p) => p.kind === "matchup" && p !== laneReason)
        .sort((a, b) => a.rating - b.rating);
    const allies = pairings
        .filter((p) => p.kind === "duo")
        .sort((a, b) => b.rating - a.rating);

    const allyWithFocus = new Map(allyWithoutFocus).set(
        focus.role,
        focus.championKey,
    );

    return {
        suggestion,
        lane,
        threats,
        allies,
        timing: analyzeTiming(
            dataset,
            fullDataset,
            allyWithFocus,
            enemy,
            config,
        ),
        resistance: analyzeResistance(
            dataset,
            enemy,
            laneReason?.otherChampionKey,
            focus.role,
        ),
    };
}

/**
 * The two champions' own strength plus what the matchup adds on top. The
 * matchup term alone is a deviation from that expectation, so on its own it
 * understates how hard a lane against a strong champion is.
 */
function headToHeadWinrate(suggestion: Suggestion, lane: FocusPairing) {
    const own = championTerm(suggestion)?.rating ?? 0;
    const opponent =
        suggestion.draftResult.enemyChampionRating.championResults.find(
            (r) =>
                r.championKey === lane.otherChampionKey &&
                r.role === lane.otherRole,
        )?.rating ?? 0;

    return ratingToWinrate(own - opponent + lane.rating);
}

function analyzeTiming(
    dataset: Dataset,
    fullDataset: Dataset,
    ally: Map<Role, string>,
    enemy: Map<Role, string>,
    config: AnalyzeDraftConfig,
): FocusTiming {
    const ours = analyzeDraftExtra(dataset, fullDataset, ally, enemy, config);
    const theirs = analyzeDraftExtra(dataset, fullDataset, enemy, ally, config);

    const lead = ours.ratingByTime.map(
        (bucket, i) =>
            (ratingToWinrate(
                bucket.totalRating - theirs.ratingByTime[i].totalRating,
            ) -
                0.5) *
            100,
    );

    const swing = lead[lead.length - 1] - lead[0];
    const verdict =
        swing <= -TIMING_SWING
            ? "early"
            : swing >= TIMING_SWING
              ? "late"
              : "neutral";

    return { lead, verdict };
}

function damageMix(physical: number, magic: number, trueDamage: number) {
    const total = physical + magic + trueDamage;
    if (total <= 0) return undefined;
    return { physical: physical / total, magic: magic / total };
}

/**
 * Boots are bought in lane, against the lane opponent; the rest of the build
 * answers the team. Both are reported, since they often disagree.
 */
function analyzeResistance(
    dataset: Dataset,
    enemy: Map<Role, string>,
    laneOpponent: string | undefined,
    laneRole: Role,
): FocusResistance | undefined {
    let physical = 0;
    let magic = 0;
    let trueDamage = 0;
    for (const [role, key] of enemy) {
        const profile = dataset.championData[key]?.statsByRole[role]
            ?.damageProfile;
        if (!profile) continue;
        physical += profile.physical;
        magic += profile.magic;
        trueDamage += profile.true;
    }

    const team = damageMix(physical, magic, trueDamage);
    if (!team) return undefined;

    const laneProfile = laneOpponent
        ? dataset.championData[laneOpponent]?.statsByRole[laneRole]
              ?.damageProfile
        : undefined;

    return {
        team,
        lane: laneProfile
            ? damageMix(laneProfile.physical, laneProfile.magic, laneProfile.true)
            : undefined,
    };
}
