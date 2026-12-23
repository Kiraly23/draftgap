import { Role } from "../models/Role";
import { analyzeMatchup, matchupPriorGames } from "../draft/analysis";
import { rolePickrates, transferableShare } from "../draft/pickrate";
import { ratingToWinrate } from "../rating/ratings";
import { ChampionStrength, PoolData, championStrength } from "./duo";

/**
 * The holes of a small pool: the opponents your best answer still does badly
 * against, and the champions that would fill them.
 *
 * Each pick is valued as the draft analysis values it, the opponent's own
 * strength aside (your pick does not change it): your champion's strength
 * plus its matchups against the lane you face. You are taken to pick the
 * best answer of your pool to what you see, so a pool is worth, against each
 * lane, its best champion there; a champion added to it is worth what it
 * beats that best by, wherever it does, weighed by how often that lane is
 * played.
 */

/**
 * The enemy roles a role is set against. Bottom faces two: the enemy bottom
 * and their support, both in lane all game.
 */
export const FACED_ROLES: Record<Role, Role[]> = {
    0: [0],
    1: [1],
    2: [2],
    3: [3, 4],
    4: [3, 4],
};

/**
 * Opponents and candidates are the champions played at least this share of
 * a role this patch. Measured on 16.24 (December 2026): at 1 %, the champions
 * kept make 94 % of bottom picks, 92 % of supports and 93 % of junglers; at
 * 0.5 %, 97 %, 95 % and 98 %, for a third more champions, the same first
 * additions and gains within 0.01 point. Under 100 ms for a bottom pool of 10.
 */
export const GAP_MIN_PICKRATE = 0.005;

/**
 * A lane is a hole when your best answer to it rates below an average
 * champion with average matchups there by more than this, in rating:
 * 7 rating is 1 point of winrate. Measured on 16.24 with the real duo's
 * pools, there is none: the weakest bottom answer is Vel'Koz into Sivir at
 * +1.6 ± 1.1 points, the weakest jungle one Evelynn into Lillia at +2.2 ±
 * 0.8. Jinx, Caitlyn, Jhin and Ezreal alone have holes, all within their
 * error (Jinx into Katarina at -0.8 ± 0.9). So a hole is shown with its
 * error, not filtered on it.
 */
export const HOLE_MARGIN = 0;

/**
 * A gain under this, in winrate per game, is shown as negligible whatever
 * its error: half a point is one more win every 200 games. Measured on 16.24
 * with the real duo's pools (10 bottoms, 9 junglers) and the default
 * `pickrateHalf`, no addition reaches it: +0.22 ± 0.07 point for the best
 * bottom, +0.07 ± 0.03 for the best jungler. Picking the best of some 40
 * candidates also flatters it: drawing the ratings from their errors, the
 * candidate picked first gains 30 to 45 % less than it shows.
 */
export const NOTICEABLE_GAIN = 0.005;

/** Champions proposed at most, each on top of the ones before. */
export const MAX_ADDITIONS = 3;

export type PoolAnswer = {
    championKey: string;
    /** Strength plus matchups, in rating: 0 for an average pick. */
    rating: number;
    ratingError: number;
};

export type PoolHole = {
    championKey: string;
    role: Role;
    /** Its share of the picks of its role, among those counted. */
    pickShare: number;
    /** Your pool's best answer to it alone. */
    best: PoolAnswer;
    /** The same as winrate, against a pick worth 0: 0.47 for -3 points. */
    winrate: number;
};

export type PoolAddition = {
    championKey: string;
    strength: ChampionStrength;
    /**
     * Winrate gained per game on average, against the pool before it: 0.004
     * for 0.4 point. Every lane counts, by how often it is played.
     */
    gain: number;
    /** One standard error of `gain`, from the uncertainty of every term. */
    gainError: number;
    /** Two standard errors clear of none. */
    significant: boolean;
    /** Over `NOTICEABLE_GAIN`: worth the games it takes to learn it. */
    noticeable: boolean;
    /** Share of games it would be your best answer in. */
    usage: number;
    /** The holes it fills: the opponents it answers better than the pool. */
    fills: string[];
};

export type PoolGaps = {
    role: Role;
    /** The pool's champions the dataset knows in that role. */
    pool: string[];
    /** The opponents your best answer does worse than an average pick to, worst first. */
    holes: PoolHole[];
    /** The opponents your best answer does the least well against, holes or not. */
    weakest: PoolHole[];
    /** Best first, each one counting the ones before as in the pool. */
    additions: PoolAddition[];
    /** Expected winrate of the pool against the lanes faced, per game. */
    poolWinrate: number;
};

/** One rating term and its standard error: a champion or a matchup. */
type Term = { id: string; rating: number; error: number };

/** What a champion of the role does against one lane, term by term. */
export type LaneValue = { championKey: string; rating: number; terms: Term[] };

export type Opponent = { championKey: string; role: Role; share: number };
export type Lane = { opponents: Opponent[]; weight: number };

const ln10Over400 = Math.log(10) / 400;
/** How much the winrate moves per rating, at that rating. */
export const slope = (rating: number) => {
    const w = ratingToWinrate(rating);
    return ln10Over400 * w * (1 - w);
};

/**
 * The lanes a role faces, how often each is played, and what any champion of
 * the role is worth in each. `own` champions keep all of their strength.
 * Undefined without an opponent the dataset knows.
 */
export function laneModel(
    data: PoolData,
    role: Role,
    own: ReadonlySet<string>,
    options: { minPickrate?: number; pickrateHalf?: number } = {},
) {
    const minPickrate = options.minPickrate ?? GAP_MIN_PICKRATE;
    const pickrate = rolePickrates(data.patch);
    const faced = FACED_ROLES[role];

    const strengths = new Map<string, ChampionStrength>();
    const strengthOf = (key: string) => {
        if (!strengths.has(key)) {
            // Raw: the share kept is applied below, yours keeping all
            const s = championStrength(data, role, key, { own: true });
            if (s && s.games > 0) strengths.set(key, s);
        }
        return strengths.get(key);
    };

    // The opponents, by role, with their share of the role's picks
    const opponentsByRole = faced.map((enemyRole) => {
        const keys = Object.keys(data.patch.championData).filter(
            (key) =>
                pickrate(key, enemyRole) >= minPickrate &&
                data.month.championData[key]?.statsByRole[enemyRole]?.games,
        );
        const total = keys.reduce((s, k) => s + pickrate(k, enemyRole), 0);
        return keys.map(
            (championKey): Opponent => ({
                championKey,
                role: enemyRole,
                share: pickrate(championKey, enemyRole) / total,
            }),
        );
    });
    if (opponentsByRole.some((o) => !o.length)) return undefined;

    // Every lane: one opponent per faced role, the roles taken independent
    let lanes: Lane[] = [{ opponents: [], weight: 1 }];
    for (const opponents of opponentsByRole) {
        lanes = lanes.flatMap((lane) =>
            opponents
                .filter(
                    (o) =>
                        !lane.opponents.some(
                            (p) => p.championKey === o.championKey,
                        ),
                )
                .map((o) => ({
                    opponents: [...lane.opponents, o],
                    weight: lane.weight * o.share,
                })),
        );
    }
    const totalWeight = lanes.reduce((s, l) => s + l.weight, 0);
    for (const lane of lanes) lane.weight /= totalWeight;

    const matchups = new Map<string, Term>();
    const matchupOf = (key: string, opponent: Opponent) => {
        const id = `m:${key}:${opponent.role}:${opponent.championKey}`;
        let term = matchups.get(id);
        if (!term) {
            const result = analyzeMatchup(
                data.month,
                role,
                key,
                opponent.role,
                opponent.championKey,
                matchupPriorGames(data.priors, role, opponent.role),
            );
            term = { id, rating: result.rating, error: result.ratingStdError };
            matchups.set(id, term);
        }
        return term;
    };
    const valueOf = (key: string, opponents: Opponent[]): LaneValue => {
        const strength = strengthOf(key)!;
        const share =
            own.has(key) || strength.rating <= 0
                ? 1
                : transferableShare(
                      strength.pickrate,
                      options.pickrateHalf ?? 0,
                  );
        const terms: Term[] = [
            {
                id: `c:${key}`,
                rating: strength.rating * share,
                error: strength.ratingError * share,
            },
            ...opponents.map((o) => matchupOf(key, o)),
        ];
        return {
            championKey: key,
            rating: terms.reduce((s, t) => s + t.rating, 0),
            terms,
        };
    };
    /** The champions of the role played often enough to be proposed. */
    const common = Object.keys(data.patch.championData).filter(
        (key) => pickrate(key, role) >= minPickrate && strengthOf(key),
    );

    return { lanes, opponentsByRole, strengthOf, valueOf, common };
}

export function poolGaps(
    data: PoolData,
    role: Role,
    pool: string[],
    options: {
        minPickrate?: number;
        maxAdditions?: number;
        /**
         * The draft analysis' `pickrateHalf`: a champion proposed keeps only
         * the part of its strength that carries over to someone who is not
         * one of its specialists. Your pool's champions keep all of theirs:
         * you are one.
         */
        pickrateHalf?: number;
    } = {},
): PoolGaps | undefined {
    const maxAdditions = options.maxAdditions ?? MAX_ADDITIONS;
    const model = laneModel(data, role, new Set(pool), options);
    if (!model) return undefined;
    const { lanes, opponentsByRole, strengthOf, valueOf, common } = model;

    const mine = [...new Set(pool)].filter((key) => strengthOf(key));
    if (!mine.length) return undefined;

    const bestOf = (keys: string[], opponents: Opponent[]) => {
        let best: LaneValue | undefined;
        for (const key of keys) {
            if (opponents.some((o) => o.championKey === key)) continue;
            const value = valueOf(key, opponents);
            if (!best || value.rating > best.rating) best = value;
        }
        return best;
    };
    const errorOf = (value: LaneValue) =>
        Math.sqrt(value.terms.reduce((s, t) => s + t.error ** 2, 0));

    // Each opponent alone, against the pool's best answer to it
    const answers: PoolHole[] = [];
    for (const opponents of opponentsByRole) {
        for (const opponent of opponents) {
            const best = bestOf(mine, [opponent]);
            if (!best) continue;
            answers.push({
                championKey: opponent.championKey,
                role: opponent.role,
                pickShare: opponent.share,
                best: {
                    championKey: best.championKey,
                    rating: best.rating,
                    ratingError: errorOf(best),
                },
                winrate: ratingToWinrate(best.rating),
            });
        }
    }
    answers.sort((a, b) => a.best.rating - b.best.rating);
    const holes = answers.filter((a) => a.best.rating < -HOLE_MARGIN);

    const candidates = common.filter((key) => !mine.includes(key));

    // The pool's best answer to every lane, updated as champions are added
    let current = lanes.map((lane) => bestOf(mine, lane.opponents));
    const poolWinrate = lanes.reduce(
        (s, lane, i) =>
            s + lane.weight * ratingToWinrate(current[i]?.rating ?? 0),
        0,
    );

    const additions: PoolAddition[] = [];
    const taken = new Set<string>();
    for (let round = 0; round < maxAdditions; round++) {
        let best:
            | { key: string; gain: number; values: (LaneValue | undefined)[] }
            | undefined;
        for (const key of candidates) {
            if (taken.has(key)) continue;
            let gain = 0;
            const values = lanes.map((lane, i) => {
                if (lane.opponents.some((o) => o.championKey === key)) {
                    return undefined;
                }
                const value = valueOf(key, lane.opponents);
                // A lane the pool has no answer to (its only champion is
                // the opponent's) is played with an average pick
                const old = current[i];
                if (value.rating <= (old?.rating ?? 0)) return undefined;
                gain +=
                    lane.weight *
                    (ratingToWinrate(value.rating) -
                        ratingToWinrate(old?.rating ?? 0));
                return value;
            });
            if (!best || gain > best.gain) best = { key, gain, values };
        }
        if (!best || best.gain <= 0) break;

        // The uncertainty of the gain, term by term: a term shared by many
        // lanes (a champion's strength) counts once, with all its weight
        const coefficients = new Map<string, { c: number; error: number }>();
        const add = (value: LaneValue, weight: number) => {
            const c = weight * slope(value.rating);
            for (const term of value.terms) {
                const seen = coefficients.get(term.id);
                coefficients.set(term.id, {
                    c: (seen?.c ?? 0) + c,
                    error: term.error,
                });
            }
        };
        let usage = 0;
        const fills = new Set<string>();
        best.values.forEach((value, i) => {
            if (!value) return;
            const old = current[i];
            usage += lanes[i].weight;
            add(value, lanes[i].weight);
            if (old) add(old, -lanes[i].weight);
        });
        const variance = [...coefficients.values()].reduce(
            (s, t) => s + (t.c * t.error) ** 2,
            0,
        );
        for (const hole of holes) {
            const value = valueOf(best.key, [
                { championKey: hole.championKey, role: hole.role, share: 0 },
            ]);
            if (value.rating > hole.best.rating) fills.add(hole.championKey);
        }

        const gainError = Math.sqrt(variance);
        additions.push({
            championKey: best.key,
            strength: strengthOf(best.key)!,
            gain: best.gain,
            gainError,
            significant: best.gain > 2 * gainError,
            noticeable: best.gain >= NOTICEABLE_GAIN,
            usage,
            fills: [...fills],
        });
        taken.add(best.key);
        current = current.map((old, i) => best.values[i] ?? old);
    }

    return {
        role,
        pool: mine,
        holes,
        weakest: answers.slice(0, 3),
        additions,
        poolWinrate,
    };
}
