import { Dataset } from "../models/dataset/Dataset";
import { Role } from "../models/Role";
import { AnalyzeDraftConfig, resolveWeights } from "../draft/analysis";
import { getSuggestions, Suggestion } from "../draft/suggestions";
import { explainSuggestion, SuggestionReason } from "../draft/explain";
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

/**
 * The bottom lane is played two against two. For those two roles the lane is
 * the pair; for the others it is the one opponent.
 */
const LANE_PARTNER: Partial<Record<Role, Role>> = {
    [Role.Bottom]: Role.Support,
    [Role.Support]: Role.Bottom,
};

export function laneRoles(role: Role): Role[] {
    const partner = LANE_PARTNER[role];
    return partner === undefined ? [role] : [role, partner];
}

export function lanePartnerRole(role: Role): Role | undefined {
    return LANE_PARTNER[role];
}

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

/** The bottom lane as the two pairs that play it. */
export type FocusDuoLane = {
    /** The enemy in the other bottom role: their support when you play ADC. */
    opponent?: FocusPairing;
    /** Your ally in the other bottom role, and what the pair is worth. */
    partner?: FocusPairing;
    /** Winrate of the whole two against two, from the players known so far. */
    winrate: number;
    /** How many of the four are known; the winrate only covers those. */
    known: number;
};

export type FocusAnalysis = {
    /** The focus champion as a candidate in this exact draft. */
    suggestion: Suggestion;
    /** Winrate of the focus champion against the lane opponent, head to head. */
    lane?: FocusPairing & { winrate: number };
    /** In the bottom lane, both pairs; the head to head alone is half of it. */
    duo?: FocusDuoLane;
    /** The enemies outside the lane, the most harmful first. */
    threats: FocusPairing[];
    /** Allies outside the lane, the most helpful first. */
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
        { ...config, minGames: 0, minPickrate: 0 },
    ).find(
        (s) => s.championKey === focus.championKey && s.role === focus.role,
    );
    if (!suggestion) return undefined;

    const pairings = explainSuggestion(suggestion, {
        limit: Number.POSITIVE_INFINITY,
    }).filter((reason): reason is FocusPairing => reason.kind !== "champion");

    const weights = resolveWeights(config);
    const inLane = laneRoles(focus.role);
    const partnerRole = LANE_PARTNER[focus.role];

    const laneReason = pairings.find(
        (p) => p.kind === "matchup" && p.otherRole === focus.role,
    );

    const lane = laneReason && {
        ...laneReason,
        winrate: laneWinrate(suggestion, [focus.role], [focus.role], weights),
    };

    const duo =
        partnerRole === undefined
            ? undefined
            : duoLane(suggestion, pairings, inLane, partnerRole, weights);

    // What the lane already shows is not repeated as a threat or an ally
    const threats = pairings
        .filter((p) => p.kind === "matchup" && !inLane.includes(p.otherRole))
        .sort((a, b) => a.rating - b.rating);
    const allies = pairings
        .filter((p) => p.kind === "duo" && !inLane.includes(p.otherRole))
        .sort((a, b) => b.rating - a.rating);

    const allyWithFocus = new Map(allyWithoutFocus).set(
        focus.role,
        focus.championKey,
    );

    return {
        suggestion,
        lane,
        duo,
        threats,
        allies,
        timing: analyzeTiming(
            dataset,
            fullDataset,
            allyWithFocus,
            enemy,
            config,
        ),
        resistance: analyzeResistance(dataset, enemy, inLane),
    };
}

/**
 * Every term of the model between the players of a lane: each side's own
 * strength, every matchup across, and the pairs within each side.
 *
 * A matchup term alone is a deviation from what the two champions' strength
 * predicts, so on its own it understates a lane against a strong champion;
 * the champions' own terms put that back. For a solo lane this is the
 * champion, the opponent and the matchup. For the bottom lane it is all four
 * players, four matchups and both duos: the lane two pairs actually play.
 */
function laneWinrate(
    suggestion: Suggestion,
    ours: Role[],
    theirs: Role[],
    weights: ReturnType<typeof resolveWeights>,
) {
    const result = suggestion.draftResult;
    let rating = 0;

    for (const r of result.allyChampionRating.championResults) {
        if (ours.includes(r.role)) rating += weights.champion * r.rating;
    }
    for (const r of result.enemyChampionRating.championResults) {
        if (theirs.includes(r.role)) rating -= weights.champion * r.rating;
    }
    for (const r of result.matchupRating.matchupResults) {
        if (ours.includes(r.roleA) && theirs.includes(r.roleB)) {
            rating += weights.matchup * r.rating;
        }
    }
    for (const r of result.allyDuoRating.duoResults) {
        if (ours.includes(r.roleA) && ours.includes(r.roleB)) {
            rating += weights.duo * r.rating;
        }
    }
    for (const r of result.enemyDuoRating.duoResults) {
        if (theirs.includes(r.roleA) && theirs.includes(r.roleB)) {
            rating -= weights.duo * r.rating;
        }
    }

    return ratingToWinrate(rating);
}

function duoLane(
    suggestion: Suggestion,
    pairings: FocusPairing[],
    inLane: Role[],
    partnerRole: Role,
    weights: ReturnType<typeof resolveWeights>,
): FocusDuoLane {
    const result = suggestion.draftResult;
    const known =
        result.allyChampionRating.championResults.filter((r) =>
            inLane.includes(r.role),
        ).length +
        result.enemyChampionRating.championResults.filter((r) =>
            inLane.includes(r.role),
        ).length;

    return {
        opponent: pairings.find(
            (p) => p.kind === "matchup" && p.otherRole === partnerRole,
        ),
        partner: pairings.find(
            (p) => p.kind === "duo" && p.otherRole === partnerRole,
        ),
        winrate: laneWinrate(suggestion, inLane, inLane, weights),
        known,
    };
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

function damageOf(
    dataset: Dataset,
    enemy: Map<Role, string>,
    roles?: Role[],
) {
    let physical = 0;
    let magic = 0;
    let trueDamage = 0;
    for (const [role, key] of enemy) {
        if (roles && !roles.includes(role)) continue;
        const profile = dataset.championData[key]?.statsByRole[role]
            ?.damageProfile;
        if (!profile) continue;
        physical += profile.physical;
        magic += profile.magic;
        trueDamage += profile.true;
    }
    return damageMix(physical, magic, trueDamage);
}

/**
 * Boots are bought in lane, against whoever is in it; the rest of the build
 * answers the team. Both are reported, since they often disagree.
 */
function analyzeResistance(
    dataset: Dataset,
    enemy: Map<Role, string>,
    inLane: Role[],
): FocusResistance | undefined {
    const team = damageOf(dataset, enemy);
    if (!team) return undefined;

    return { team, lane: damageOf(dataset, enemy, inLane) };
}
