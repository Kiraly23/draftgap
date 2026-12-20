import { ChampionData } from "../models/dataset/ChampionData";
import { Dataset } from "../models/dataset/Dataset";
import { Role } from "../models/Role";
import { ratingToWinrate } from "../rating/ratings";
import { botLanePlan, BotLanePlan } from "../focus/bot-lane-plan";
import {
    AnalyzeDraftConfig,
    analyzeMatchup,
    matchupPriorGames,
    resolvePriorGames,
} from "./analysis";
import { DraftExtraAnalysis } from "./extra-analysis";
import { analyzeTeamShape } from "./team-shape";

/**
 * The game lengths the dataset splits each champion's winrate into, in
 * minutes, as the scaling chart labels them.
 */
export const GAME_LENGTHS = ["0-20", "20-25", "25-30", "30-35", "35+"];

/**
 * How far apart two teams' curves move between the shortest and the longest
 * games, in winrate points. Over 3 000 drafts drawn as they are played
 * (December 2026, patch 16.24), half moved by more than 9 points and a tenth
 * by more than 18: below 9 there is nothing to plan around.
 */
export const TEMPO_SHIFT = 9;
export const TEMPO_SHIFT_STRONG = 18;

/**
 * A share of one damage type the enemy reaches in a tenth of compositions
 * only, the same threshold as the team-shape warning: past it, one kind of
 * resistance answers most of their damage.
 */
export const LOPSIDED_DAMAGE = 0.72;

/**
 * Gaps past which a lane is worth a word, in winrate points, each the median
 * of its size over the same 3 000 drafts: half of them pass it. Junglers'
 * curves in the shortest games spread wider than the two-against-two bottom
 * lane's matchups.
 */
export const JUNGLE_EARLY_GAP = 2.5;
export const BOT_LANE_GAP = 1.6;

const points = (rating: number) => (ratingToWinrate(rating) - 0.5) * 100;

export type Tempo = {
    /** Your curve minus theirs, in winrate points, by game length. */
    gaps: number[];
    /** The longest games' gap minus the shortest's: above 0, you scale. */
    shift: number;
    side: "early" | "late" | "even";
    strong: boolean;
    /** The first game length where the gap changes sign. */
    turn?: number;
};

/**
 * Which team's champions win more of the short games and which of the long
 * ones. Winrates by game length carry a selection: games end early because
 * someone stomped, so the shortest games read as an early strength the
 * stronger team would have anyway. The shape is what to read, not the size.
 */
export function tempoOf(
    ally: DraftExtraAnalysis,
    enemy: DraftExtraAnalysis,
): Tempo {
    const gaps = ally.ratingByTime.map((t, i) =>
        points(t.totalRating - enemy.ratingByTime[i].totalRating),
    );
    const shift = gaps[gaps.length - 1] - gaps[0];
    // A gap of exactly zero is level, not a side: only a change from the last
    // side held to the opposite one is a turn.
    let held = 0;
    let turn = -1;
    for (let i = 0; i < gaps.length; i++) {
        const side = Math.sign(gaps[i]);
        if (side === 0) continue;
        if (held !== 0 && side !== held) {
            turn = i;
            break;
        }
        held = side;
    }
    return {
        gaps,
        shift,
        side:
            Math.abs(shift) < TEMPO_SHIFT
                ? "even"
                : shift > 0
                  ? "late"
                  : "early",
        strong: Math.abs(shift) >= TEMPO_SHIFT_STRONG,
        turn: turn > 0 ? turn : undefined,
    };
}

export type DamageMix = {
    physical: number;
    magic: number;
    true: number;
    /** Set when one type is past `LOPSIDED_DAMAGE`. */
    lopsided?: "physical" | "magic";
};

/** The enemy's damage by type, as shares of their whole. */
export function damageMixOf(
    dataset: Dataset,
    team: Map<Role, string>,
): DamageMix | undefined {
    const { damage } = analyzeTeamShape(dataset, team);
    const total = damage.magic + damage.physical + damage.true;
    if (total <= 0) return undefined;
    return {
        physical: damage.physical / total,
        magic: damage.magic / total,
        true: damage.true / total,
        lopsided:
            damage.dominantShare >= LOPSIDED_DAMAGE
                ? damage.dominantType
                : undefined,
    };
}

export type LaneMatchup = {
    /** Rating to your side from the pairs of this lane, shrunk. */
    rating: number;
    ratingStdError: number;
    /** Games of the thinnest pair, for how far to trust it. */
    games: number;
};

/** The sum of the matchups between the given roles of each side. */
function laneMatchup(
    dataset: Dataset,
    team: Map<Role, string>,
    enemy: Map<Role, string>,
    roles: Role[],
    config: AnalyzeDraftConfig,
): LaneMatchup | undefined {
    const priors = resolvePriorGames(config);
    let rating = 0;
    let variance = 0;
    let games = Infinity;
    let pairs = 0;
    for (const allyRole of roles) {
        const ally = team.get(allyRole);
        if (!ally) continue;
        for (const enemyRole of roles) {
            const foe = enemy.get(enemyRole);
            if (!foe) continue;
            const m = analyzeMatchup(
                dataset,
                allyRole,
                ally,
                enemyRole,
                foe,
                matchupPriorGames(priors, allyRole, enemyRole),
            );
            rating += m.rating;
            variance += m.ratingStdError ** 2;
            games = Math.min(games, m.games);
            pairs++;
        }
    }
    if (!pairs) return undefined;
    return { rating, ratingStdError: Math.sqrt(variance), games };
}

export type BotLaneRead = LaneMatchup & { plan?: BotLanePlan };

/** Your bottom lane against theirs: the two-against-two, and its kind. */
export function botLaneOf(
    fullDataset: Dataset,
    team: Map<Role, string>,
    enemy: Map<Role, string>,
    config: AnalyzeDraftConfig,
): BotLaneRead | undefined {
    const roles = [Role.Bottom, Role.Support];
    if (!team.has(Role.Bottom) || !enemy.has(Role.Bottom)) return undefined;
    const lane = laneMatchup(fullDataset, team, enemy, roles, config);
    if (!lane) return undefined;

    const champion = (map: Map<Role, string>, role: Role) => {
        const key = map.get(role);
        return key
            ? (fullDataset.championData[key] as ChampionData | undefined)
            : undefined;
    };
    const you = champion(team, Role.Bottom);
    return {
        ...lane,
        plan: you
            ? botLanePlan(
                  you,
                  champion(enemy, Role.Bottom),
                  champion(team, Role.Support),
                  champion(enemy, Role.Support),
              )
            : undefined,
    };
}

export type JungleRead = LaneMatchup & {
    /** Your jungler's curve minus theirs in the shortest games, in points. */
    earlyGap: number;
};

/** Your jungler against theirs: their matchup, and who is stronger early. */
export function jungleOf(
    fullDataset: Dataset,
    team: Map<Role, string>,
    enemy: Map<Role, string>,
    config: AnalyzeDraftConfig,
    ally: DraftExtraAnalysis,
    foe: DraftExtraAnalysis,
): JungleRead | undefined {
    const lane = laneMatchup(fullDataset, team, enemy, [Role.Jungle], config);
    if (!lane) return undefined;
    const early = (extra: DraftExtraAnalysis) =>
        extra.ratingByTime[0].championResults.find(
            (c) => c.role === Role.Jungle,
        )?.rating ?? 0;
    return { ...lane, earlyGap: points(early(ally) - early(foe)) };
}

/**
 * A lane gap past which a jungler plays around it, in winrate points: the
 * bottom lane's median gap, applied to every lane. Smaller, or not beyond
 * its own uncertainty, the lane is played on its waves rather than its
 * matchup.
 */
export const LANE_LEAN = BOT_LANE_GAP;

export type JungleLane = {
    lane: "top" | "middle" | "bot";
    /** The lane's matchup to your side, in winrate points. */
    points: number;
    lean: "winning" | "losing" | "even";
};

/**
 * Where a jungler plays: each lane both sides have picked, by its matchup,
 * winners first. A winning lane is where ganks and objectives pay; a losing
 * one is covered rather than ganked.
 */
export function lanesForJungler(
    fullDataset: Dataset,
    team: Map<Role, string>,
    enemy: Map<Role, string>,
    config: AnalyzeDraftConfig,
): JungleLane[] {
    const lanes: [JungleLane["lane"], Role[]][] = [
        ["top", [Role.Top]],
        ["middle", [Role.Middle]],
        ["bot", [Role.Bottom, Role.Support]],
    ];
    const result: JungleLane[] = [];
    for (const [lane, roles] of lanes) {
        if (!team.has(roles[0]) || !enemy.has(roles[0])) continue;
        const read = laneMatchup(fullDataset, team, enemy, roles, config);
        if (!read) continue;
        const value = points(read.rating);
        const margin = Math.abs(
            points(read.rating + read.ratingStdError) - value,
        );
        const clear = Math.abs(value) >= LANE_LEAN && Math.abs(value) > margin;
        result.push({
            lane,
            points: value,
            lean: !clear ? "even" : value > 0 ? "winning" : "losing",
        });
    }
    return result.sort((a, b) => b.points - a.points);
}
