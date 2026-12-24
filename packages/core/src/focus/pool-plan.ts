import { Role, ROLES } from "../models/Role";
import { ratingToWinrate } from "../rating/ratings";
import type { PoolData } from "../duo/duo";
import {
    laneModel,
    LaneValue,
    NOTICEABLE_GAIN,
    slope,
} from "../duo/pool-gaps";

/**
 * A pool of a few champions to practise, for one role.
 *
 * Each champion is valued against each lane as in `poolGaps`, and you are
 * taken to play the best answer still available: any champion of the pool can
 * be banned or taken, which is what a second and a third one are for. The
 * champions are picked one at a time, each for what it adds to the ones
 * before. A champion you have started is preferred to a new one, and the one
 * you play most among those the data cannot separate: learning a new champion
 * has to bring a gain that shows.
 */

/** What you know of a champion: games in the role, mastery points anywhere. */
export type Familiarity = { games: number; points: number };

/**
 * What you know of each champion in a role, from every record there is. Games
 * are counted once by their id; `record` has no ids and may cover the same
 * ones, so the larger count wins.
 */
export function knownChampions(
    games: { gameId: number; championKey: string }[],
    record: Record<string, { games: number }>,
    mastery: Record<string, number>,
) {
    const known: Record<string, Familiarity> = {};
    const of = (key: string) => (known[key] ??= { games: 0, points: 0 });
    for (const { championKey } of new Map(
        games.map((game) => [game.gameId, game]),
    ).values()) {
        of(championKey).games++;
    }
    for (const [key, { games }] of Object.entries(record)) {
        of(key).games = Math.max(of(key).games, games);
    }
    for (const [key, points] of Object.entries(mastery)) {
        of(key).points = points;
    }
    return known;
}

/**
 * From either one, a champion is not new to you. A game is worth about 1,000
 * points. Measured on the real duo: at 10 games, no champion qualifies and the
 * plan is five champions to learn from nothing.
 */
export const STARTED = { games: 3, points: 3_000 };

/**
 * From either one, you get all of a champion's strength, as its specialists
 * do. Below, only the share that carries over (see `transferableShare`).
 */
export const PRACTISED = { games: 10, points: 10_000 };

/**
 * How often a champion of the pool is assumed banned or taken before your
 * turn. The dataset has no ban rate, so every champion gets the same.
 */
export const UNAVAILABLE = 0.2;

/**
 * Points say nothing of the role they were earned in, so they only count in
 * the one where the champion plays most of its games: 16,000 points on
 * Katarina do not make a bottom laner.
 */
export function isMainRole(data: PoolData, role: Role, championKey: string) {
    const stats = data.month.championData[championKey]?.statsByRole;
    if (!stats) return false;
    const total = ROLES.reduce<number>((sum, r) => sum + (stats[r]?.games ?? 0), 0);
    return total > 0 && (stats[role]?.games ?? 0) > total / 2;
}

export type PlanOptions = {
    size: number;
    /** Champions the pool must have, in the order you gave. */
    keep?: string[];
    /** Champions it must not have. */
    exclude?: Iterable<string>;
    known?: Record<string, Familiarity>;
    pickrateHalf?: number;
    minPickrate?: number;
    unavailable?: number;
};

export type PlanPick = {
    championKey: string;
    /** "kept" by you, "started" for one you already play, "learn" if new. */
    reason: "kept" | "started" | "learn";
    /** Points are 0 when they come from another role. */
    known: Familiarity;
    /** Share of games you would play it in. */
    usage: number;
    /**
     * When it is banned and the rest of the pool is open: the champion to play
     * most often instead, and the winrate lost per game. Absent in a pool of
     * one.
     */
    ifBanned?: { championKey: string; loss: number };
};

export type PoolComparison = {
    /** Winrate per game over the other pool: 0.004 for 0.4 point. */
    gain: number;
    /** One standard error of `gain`. */
    gainError: number;
    /** Two standard errors clear of none. */
    significant: boolean;
    /** At least `NOTICEABLE_GAIN`. */
    noticeable: boolean;
};

export type PoolPlan = {
    /** The most played first. */
    picks: PlanPick[];
    /**
     * The champions you play most in the role, as many as the plan has, and
     * what the plan is worth over them. Absent when you have started none.
     */
    current?: { pool: string[] } & PoolComparison;
};

/** For each lane, the pool's answers, the best first. */
type Answers = LaneValue[][];

export function planPool(
    data: PoolData,
    role: Role,
    options: PlanOptions,
): PoolPlan | undefined {
    const unavailable = options.unavailable ?? UNAVAILABLE;
    const excluded = new Set(options.exclude);
    const keep = [...new Set(options.keep)].filter((k) => !excluded.has(k));

    const known = new Map<string, Familiarity>();
    for (const [key, { games, points }] of Object.entries(
        options.known ?? {},
    )) {
        known.set(key, {
            games,
            points: isMainRole(data, role, key) ? points : 0,
        });
    }
    const knownOf = (key: string) => known.get(key) ?? { games: 0, points: 0 };
    const reached = (from: Familiarity) =>
        [...known.keys()].filter((key) => {
            const { games, points } = knownOf(key);
            return games >= from.games || points >= from.points;
        });

    const model = laneModel(data, role, new Set(reached(PRACTISED)), {
        pickrateHalf: options.pickrateHalf,
        minPickrate: options.minPickrate,
    });
    if (!model) return undefined;
    const { lanes, strengthOf, valueOf, common } = model;

    const valued = new Map<string, (LaneValue | undefined)[]>();
    const valuesOf = (key: string) => {
        let values = valued.get(key);
        if (!values) {
            values = lanes.map(({ opponents }) =>
                opponents.some((o) => o.championKey === key)
                    ? undefined
                    : valueOf(key, opponents),
            );
            valued.set(key, values);
        }
        return values;
    };
    const answersWith = (answers: Answers, key: string): Answers => {
        const values = valuesOf(key);
        return answers.map((lane, i) => {
            const value = values[i];
            if (!value) return lane;
            const at = lane.findIndex((v) => v.rating < value.rating);
            return at < 0 ? [...lane, value] : lane.toSpliced(at, 0, value);
        });
    };
    const answersOf = (pool: string[]) =>
        pool.reduce(answersWith, lanes.map(() => []) as Answers);

    /** Calls `visit` with each answer and how often it is the one played. */
    const eachPlayed = (
        answers: Answers,
        missing: number,
        visit: (value: LaneValue, weight: number) => void,
    ) =>
        answers.forEach((lane, i) => {
            let weight = lanes[i].weight;
            for (const value of lane) {
                visit(value, weight * (1 - missing));
                weight *= missing;
            }
        });
    /** Winrate over an average pick, which is what is left with no answer. */
    const edgeOf = (answers: Answers, missing = unavailable) => {
        let edge = 0;
        eachPlayed(answers, missing, (value, weight) => {
            edge += weight * (ratingToWinrate(value.rating) - 0.5);
        });
        return edge;
    };
    const usageOf = (answers: Answers, missing = unavailable) => {
        const usage = new Map<string, number>();
        eachPlayed(answers, missing, ({ championKey }, weight) =>
            usage.set(championKey, (usage.get(championKey) ?? 0) + weight),
        );
        return usage;
    };

    /** `a` over `b`. What both rest on cancels out, uncertainty included. */
    const compare = (a: Answers, b: Answers): PoolComparison => {
        const terms = new Map<string, { weight: number; error: number }>();
        const add = (sign: number) => (value: LaneValue, weight: number) => {
            const c = sign * weight * slope(value.rating);
            for (const { id, error } of value.terms) {
                const seen = terms.get(id);
                if (seen) seen.weight += c;
                else terms.set(id, { weight: c, error });
            }
        };
        eachPlayed(a, unavailable, add(1));
        eachPlayed(b, unavailable, add(-1));
        let variance = 0;
        for (const t of terms.values()) variance += (t.weight * t.error) ** 2;
        const gain = edgeOf(a) - edgeOf(b);
        const gainError = Math.sqrt(variance);
        return {
            gain,
            gainError,
            significant: Math.abs(gain) > 2 * gainError,
            noticeable: Math.abs(gain) >= NOTICEABLE_GAIN,
        };
    };

    const byFamiliarity = (a: string, b: string) =>
        knownOf(b).games - knownOf(a).games ||
        knownOf(b).points - knownOf(a).points;
    const started = reached(STARTED)
        .filter((key) => strengthOf(key))
        .sort(byFamiliarity);
    const candidates = [...new Set([...started, ...common])].filter(
        (key) => !excluded.has(key),
    );

    const reasons = new Map<string, PlanPick["reason"]>(
        keep
            .filter((key) => strengthOf(key))
            .slice(0, options.size)
            .map((key) => [key, "kept"]),
    );
    let answers = answersOf([...reasons.keys()]);
    while (reasons.size < options.size) {
        const choices = candidates
            .filter((key) => !reasons.has(key))
            .map((key) => {
                const next = answersWith(answers, key);
                return { key, next, edge: edgeOf(next) };
            })
            .sort((a, b) => b.edge - a.edge);
        if (!choices.length) break;

        const [best] = choices;
        const close = choices
            .filter(({ key, next }) => {
                if (!started.includes(key)) return false;
                const { significant, noticeable } = compare(best.next, next);
                return !(significant && noticeable);
            })
            .sort((a, b) => byFamiliarity(a.key, b.key));
        const choice = close[0] ?? best;
        reasons.set(
            choice.key,
            started.includes(choice.key) ? "started" : "learn",
        );
        answers = choice.next;
    }
    if (!reasons.size) return undefined;

    const usage = usageOf(answers);
    const open = edgeOf(answers, 0);
    const picks = [...reasons].map(([championKey, reason]): PlanPick => {
        const rest = answersOf(
            [...reasons.keys()].filter((key) => key !== championKey),
        );
        const next = [...usageOf(rest, 0)]
            .filter(([, share]) => share > 0)
            .sort((a, b) => b[1] - a[1])[0]?.[0];
        return {
            championKey,
            reason,
            known: knownOf(championKey),
            usage: usage.get(championKey) ?? 0,
            ifBanned: next
                ? { championKey: next, loss: open - edgeOf(rest, 0) }
                : undefined,
        };
    });

    const pool = started.slice(0, options.size);
    return {
        picks: picks.sort((a, b) => b.usage - a.usage),
        current: pool.length
            ? { pool, ...compare(answers, answersOf(pool)) }
            : undefined,
    };
}
