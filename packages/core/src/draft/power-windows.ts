import { defaultChampionRoleData } from "../models/dataset/ChampionRoleData";
import { Dataset } from "../models/dataset/Dataset";
import { Role } from "../models/Role";
import { ratingToWinrate } from "../rating/ratings";
import { getPriorGames } from "../risk/risk-level";
import { AnalyzeDraftConfig } from "./analysis";
import { DraftExtraAnalysis } from "./extra-analysis";
import { GAME_LENGTHS, tempoOf } from "./game-plan";

/** The minute each game length starts at, and the last one's end for words. */
export const WINDOW_START = [0, 20, 25, 30, 35];

/**
 * How many standard errors of the gap between the best and the worst game
 * length make a window worth a word.
 *
 * The best and the worst are picked after the fact among five, so the plain
 * two-standard-error test is too lenient: with flat curves it would fire on
 * a quarter of drafts. The 95 % point of the range of five equal normals is
 * 3,86 standard errors of one, that is 2,73 of the difference of two.
 */
export const WINDOW_Z = 2.73;

/**
 * Gaps between your best and worst game length, in winrate points, past which
 * the shape earns advice, then a strong word. Over 3 000 drafts drawn as they
 * are played (December 2026, patch 16.24, measure `power-windows-measure.ts`
 * in the session scratchpad), five against five:
 *
 * - the gap's median was 13,3 points (p10 5,4, p90 24,7), its standard error
 *   1,2 (p90 1,6): 97 % of drafts pass `WINDOW_Z`, noise almost never decides;
 * - the plain two-standard-error test would fire on 23 % of flat curves with
 *   the same errors, `WINDOW_Z` on 4 %.
 *
 * So the size decides: below the median, the shape is that of most drafts and
 * the advice would read the same every game. Half of full drafts get advice,
 * a tenth a strong one; with three champions a side, about a third.
 */
export const WINDOW_SPREAD = 13.3;
export const WINDOW_SPREAD_STRONG = 24.7;

export type PowerWindow = {
    /** As the dataset labels it, "25-30" for instance. */
    length: string;
    /** The minute it starts at. */
    start: number;
    /** Your curve minus theirs, in winrate points. */
    gap: number;
    gapStdError: number;
};

export type PowerWindowAdvice = {
    /** Where your best game length sits against your worst. */
    shape: "early" | "late" | "middle" | "dip";
    /**
     * The minute the advice turns on: until which you push when early, from
     * which you fight when late, around which you play when in the middle.
     */
    minute: number;
    /** Set when the gap is past `WINDOW_SPREAD_STRONG`. */
    strong: boolean;
};

export type PowerWindows = {
    windows: PowerWindow[];
    best: number;
    worst: number;
    /** The best window's gap minus the worst's, in points. */
    spread: number;
    spreadStdError: number;
    /** The spread in standard errors: past `WINDOW_Z`, not noise. */
    z: number;
    /** Only when the spread is both real and large enough to plan around. */
    advice?: PowerWindowAdvice;
};

const pointsPerRating = (rating: number) => {
    const w = ratingToWinrate(rating);
    return (100 * Math.LN10 * w * (1 - w)) / 400;
};

/**
 * The variance, in rating, of each game length's sum for one team, from the
 * same shrunk winrates as `analyzeDraftExtra`. Each champion's base winrate
 * holds far more games than one length, its own error is left out.
 */
function bucketVariance(
    fullDataset: Dataset,
    team: Map<Role, string>,
    config: AnalyzeDraftConfig,
) {
    const prior = getPriorGames(config.riskLevel).champion;
    const variance = GAME_LENGTHS.map(() => 0);
    for (const [role, key] of team) {
        const stats =
            fullDataset.championData[key]?.statsByRole[role] ??
            defaultChampionRoleData();
        const base = (stats.wins + prior * 0.5) / (stats.games + prior);
        GAME_LENGTHS.forEach((_, i) => {
            const bucket = stats.statsByTime[i] ?? { wins: 0, games: 0 };
            const p = (bucket.wins + prior * base) / (bucket.games + prior);
            const pVariance =
                (bucket.games * p * (1 - p)) / (bucket.games + prior) ** 2;
            const slope = 400 / (Math.LN10 * p * (1 - p));
            variance[i] += pVariance * slope ** 2;
        });
    }
    return variance;
}

/** The first index from `from` on where `test` holds, else the last. */
const firstFrom = (
    gaps: number[],
    from: number,
    test: (g: number) => boolean,
) => {
    for (let i = from; i < gaps.length; i++) if (test(gaps[i])) return i;
    return gaps.length - 1;
};

function adviceOf(gaps: number[], best: number, worst: number, spread: number) {
    const mid = (gaps[best] + gaps[worst]) / 2;
    const strong = spread >= WINDOW_SPREAD_STRONG;
    const last = gaps.length - 1;
    if (best < worst) {
        if (worst === last || best === 0) {
            // Ahead early, behind late: push until the curve falls past half.
            const fade = firstFrom(gaps, best + 1, (g) => g <= mid);
            return {
                shape: "early",
                minute: WINDOW_START[fade],
                strong,
            } as const;
        }
        // Best then worst, both inside: a dip after the best window.
        return { shape: "dip", minute: WINDOW_START[worst], strong } as const;
    }
    if (best === last || worst === 0) {
        // Behind early, ahead late: hold until the curve climbs past half.
        const turn = firstFrom(gaps, worst + 1, (g) => g >= mid);
        return { shape: "late", minute: WINDOW_START[turn], strong } as const;
    }
    return { shape: "middle", minute: WINDOW_START[best], strong } as const;
}

/**
 * When in the game your draft is at its strongest against theirs, by game
 * length, with how sure that is.
 *
 * The gaps are those of `tempoOf`: each champion's winrate in games of that
 * length against its own average, summed by team. Short games are often
 * stomps, so the curve's height says little; its shape is what to read. Teams
 * may be partial: only the champions known count, on both sides.
 */
export function powerWindowsOf(
    fullDataset: Dataset,
    team: Map<Role, string>,
    enemy: Map<Role, string>,
    config: AnalyzeDraftConfig,
    ally: DraftExtraAnalysis,
    foe: DraftExtraAnalysis,
): PowerWindows | undefined {
    if (!team.size || !enemy.size) return undefined;
    const { gaps } = tempoOf(ally, foe);
    const allyVariance = bucketVariance(fullDataset, team, config);
    const foeVariance = bucketVariance(fullDataset, enemy, config);
    const rating = (i: number) =>
        ally.ratingByTime[i].totalRating - foe.ratingByTime[i].totalRating;

    const windows = gaps.map((gap, i) => ({
        length: GAME_LENGTHS[i],
        start: WINDOW_START[i],
        gap,
        gapStdError:
            Math.sqrt(allyVariance[i] + foeVariance[i]) *
            pointsPerRating(rating(i)),
    }));

    let best = 0;
    let worst = 0;
    gaps.forEach((g, i) => {
        if (g > gaps[best]) best = i;
        if (g < gaps[worst]) worst = i;
    });
    const spread = gaps[best] - gaps[worst];
    // Lengths hold different games, so their errors add.
    const spreadStdError = Math.hypot(
        windows[best].gapStdError,
        windows[worst].gapStdError,
    );
    const z = spreadStdError > 0 ? spread / spreadStdError : 0;

    return {
        windows,
        best,
        worst,
        spread,
        spreadStdError,
        z,
        advice:
            z >= WINDOW_Z && spread >= WINDOW_SPREAD
                ? adviceOf(gaps, best, worst, spread)
                : undefined,
    };
}
