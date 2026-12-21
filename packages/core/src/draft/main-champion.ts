import { Dataset } from "../models/dataset/Dataset";
import { Role } from "../models/Role";
import { ratingToWinrate } from "../rating/ratings";
import {
    AnalyzeDraftConfig,
    analyzeChampion,
    analyzeDuo,
    analyzeMatchup,
    matchupPriorGames,
    resolvePriorGames,
} from "./analysis";
import { personalRatingAdjustment } from "./personal-stats";
import {
    BLIND_EXPOSURE,
    Counter,
    PLAUSIBLE_PICKRATE,
    counterRisk,
} from "./pick-order";
import { rolePickrates, transferableShare } from "./pickrate";
import { getStats } from "./utils";

/**
 * Which champion to play every game: the one that wins the most over a
 * season, not the one with the best average winrate.
 *
 * A champion's winrate is already its average over the drafts it was played
 * in. What a one-trick changes is who it is played with and against: a
 * support you do not choose, your jungler on one of his champions, opponents
 * as often as they are played (and, as an option, now and then an enemy
 * bottom lane that picks after you to counter you). Each of those is read as
 * the draft analysis reads it (the synergy or matchup beyond the two
 * winrates, plus the support's own strength), and counted as
 * the difference between the partners or opponents drawn that way and the
 * ones the champion actually met in the dataset: that difference, not the
 * synergy itself, is what its winrate does not already hold.
 *
 * Every figure is a rating (Elo scale, `ratingToWinrate`), so they add up.
 */

/**
 * The chance, in a game, that the enemy bottom lane picks after you and takes
 * one of your three worst matchups.
 *
 * Measured on patch 16.24 (30 days to 2026-12-11), the dataset holds none of
 * it: for each marksman, its matchups against opponents drawn by pickrate
 * minus against the ones it met, set against its raw blind risk, give a
 * chance of −0.006 ± 0.009 (29 marksmen, pickrate-weighted least squares
 * through zero, bootstrap error). Opponents are, in practice, drawn at
 * random, so the season counts no counter-pick; the blind risk is shown
 * apart, for the games where you do pick first into a lane that has seen
 * you. Kept as an option to price a scouted one-trick.
 */
export const COUNTER_CHANCE = 0;

/**
 * Drafts drawn per champion. At 4 000, the season winrate moves by about
 * 0.02 point from one seed to the next (seeds 7 and 99), a twentieth of its
 * uncertainty. Under 200 ms for the 29 marksmen of patch 16.24.
 */
export const SEASON_DRAWS = 4000;

/** Two-sided 90 %: the intervals shown, and the test for a tie with the first. */
const Z90 = 1.645;

/** Draws of the null used for the error of the blind risk. */
const NULL_DRAWS = 400;

export type Component = {
    /** Rating, positive when it helps you win. */
    rating: number;
    ratingStdError: number;
};

/** A synergy or a matchup with one champion. */
export type Cell = Component & {
    championKey: string;
    role: Role;
    /** How often it comes up: its pickrate, or its weight in the pool. */
    weight: number;
    /** Games of the pair in the dataset, 30 days. */
    games: number;
};

export type SupportSynergy = Component & {
    /** Every support played, with its synergy. */
    supports: Cell[];
    /**
     * The part of `rating` that is the supports' own strength, drawn by
     * pickrate rather than met: the rest is their synergy.
     */
    strength: number;
    /**
     * How much the synergy varies from one support to the next, in rating,
     * with the spread the luck of the samples alone would give taken out: 0
     * means it works the same with everyone.
     */
    spread: number;
};

/**
 * What `counterRisk` reads, raw: the shrink of the matchups roughly offsets
 * the luck of their worst three (see `BLIND_EXPOSURE`). The error is the
 * spread that reading would have on matchups drawn with their own noise.
 */
export type BlindRisk = Component & {
    counters: Counter[];
};

export type Scaling = {
    /** Winrate in each of `GAME_LENGTHS`, 30 days, with its games. */
    buckets: { games: number; winrate: number }[];
    /** The longest games' winrate minus the shortest's. */
    shift: number;
};

export type Season = {
    /**
     * Mean winrate over the drafts drawn, every other champion average but
     * for the supports' strength.
     */
    winrate: number;
    /** 90 % interval of `winrate`, from the uncertainty of the components. */
    low: number;
    high: number;
    rating: number;
    ratingStdError: number;
    /**
     * The 10th and 90th percentile of a single draft's winrate: how much
     * the draft moves it, not how sure the mean is.
     */
    draftLow: number;
    draftHigh: number;
};

export type MainChampionScore = {
    championKey: string;
    /** Share of the role's games, 30 days. The dataset has no banrate. */
    pickrate: number;
    games: number;
    /** Its winrate this patch, shrunk to its 30 days, as the draft reads it. */
    strength: Component;
    /** Opponents drawn by pickrate rather than the ones it met. */
    matchups: Component;
    /** What a counter-pick costs over an opponent drawn at random. */
    blind: BlindRisk;
    /** Supports drawn by pickrate rather than the ones it played with. */
    support: SupportSynergy;
    /** The jungler's pool, or junglers by pickrate without one. */
    jungle: Component & { partners: Cell[] };
    /** Your own record on it, when personal stats are on. */
    personal?: Component;
    /** Informative only: already in the strength. */
    scaling: Scaling;
    season: Season;
    /** Its season winrate is not told apart from the first's at 90 %. */
    tiedWithFirst: boolean;
};

export type MainChampionOptions = {
    role?: Role;
    partnerRole?: Role;
    /** The jungler's champions with how often he plays each. */
    partnerPool?: { championKey: string; weight: number }[];
    counterChance?: number;
    /** Candidates and opponents: played this share of the role or more. */
    minPickrate?: number;
    /** Only the candidates with this Riot class, as "Marksman". */
    tag?: string;
    draws?: number;
    seed?: number;
};

export type MainChampionRanking = {
    champions: MainChampionScore[];
    /** How many share the first place: tied with the first at 90 %. */
    tiedAtTop: number;
    counterChance: number;
    /**
     * Whether the dataset carries champion classes: some (the elo brackets)
     * do not, and a class filter there is dropped.
     */
    hasClasses: boolean;
};

/** A seeded generator, so the same data ranks the same way every time. */
function random(seed: number) {
    let state = seed >>> 0 || 1;
    return () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 4294967296;
    };
}

function gaussian(next: () => number) {
    const u = Math.max(next(), 1e-12);
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * next());
}

/** Draws an index with chance proportional to its weight. */
function sampler(weights: number[]) {
    const cumulative: number[] = [];
    let total = 0;
    for (const w of weights) cumulative.push((total += w));
    return (u: number) => {
        const x = u * total;
        let lo = 0;
        let hi = cumulative.length - 1;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (cumulative[mid] < x) lo = mid + 1;
            else hi = mid;
        }
        return lo;
    };
}

const normalize = (weights: number[]) => {
    const total = weights.reduce((s, w) => s + w, 0);
    return weights.map((w) => (total > 0 ? w / total : 0));
};

/**
 * The cells averaged with the weights drawn minus with the games actually
 * played, and its noise: one table, two weightings, so only the cells whose
 * share differs carry any.
 */
function drawnOverMet(drawn: Cell[], met: Cell[]) {
    const byKey = new Map<string, { cell: Cell; drawn: number; met: number }>();
    const d = normalize(drawn.map((c) => c.weight));
    const m = normalize(met.map((c) => c.games));
    drawn.forEach((cell, i) =>
        byKey.set(cell.championKey, { cell, drawn: d[i], met: 0 }),
    );
    met.forEach((cell, i) => {
        const entry = byKey.get(cell.championKey);
        if (entry) entry.met = m[i];
        else byKey.set(cell.championKey, { cell, drawn: 0, met: m[i] });
    });
    let rating = 0;
    let variance = 0;
    let baseline = 0;
    for (const { cell, drawn, met } of byKey.values()) {
        rating += (drawn - met) * cell.rating;
        variance += ((drawn - met) * cell.ratingStdError) ** 2;
        baseline += met * cell.rating;
    }
    return { rating, ratingStdError: Math.sqrt(variance), baseline };
}

/**
 * How much the blind risk would move from the luck of the samples alone: its
 * spread on matchups with no effect, each drawn with its own noise.
 */
function riskSpread(cells: Cell[], next: () => number) {
    const w = normalize(cells.map((c) => c.weight));
    const k = Math.min(3, cells.length);
    if (!k) return 0;
    let sum = 0;
    let squares = 0;
    const draw = new Array<number>(cells.length);
    for (let i = 0; i < NULL_DRAWS; i++) {
        let mean = 0;
        for (let j = 0; j < cells.length; j++) {
            draw[j] = gaussian(next) * cells[j].ratingStdError;
            mean += w[j] * draw[j];
        }
        const worst = [...draw].sort((a, b) => a - b).slice(0, k);
        const value = mean - worst.reduce((s, x) => s + x, 0) / k;
        sum += value;
        squares += value * value;
    }
    const mean = sum / NULL_DRAWS;
    return Math.sqrt(Math.max(0, squares / NULL_DRAWS - mean * mean));
}

function scalingOf(fullDataset: Dataset, championKey: string, role: Role) {
    const buckets = (
        fullDataset.championData[championKey]?.statsByRole[role]?.statsByTime ??
        []
    ).map((b) => ({
        games: b.games,
        winrate: b.games > 0 ? b.wins / b.games : 0.5,
    }));
    const shift =
        buckets.length > 1
            ? buckets[buckets.length - 1].winrate - buckets[0].winrate
            : 0;
    return { buckets, shift };
}

/**
 * Every champion of a role played often enough, ranked by the winrate it
 * would give over a season of games, with each part of it apart.
 */
export function mainChampion(
    dataset: Dataset,
    fullDataset: Dataset,
    config: AnalyzeDraftConfig,
    options: MainChampionOptions = {},
): MainChampionRanking {
    const role = options.role ?? Role.Bottom;
    const partnerRole = options.partnerRole ?? Role.Jungle;
    const counterChance = options.counterChance ?? COUNTER_CHANCE;
    const minPickrate = options.minPickrate ?? PLAUSIBLE_PICKRATE;
    const draws = options.draws ?? SEASON_DRAWS;
    const priors = resolvePriorGames(config);
    const pickrate = rolePickrates(fullDataset);
    const keys = Object.keys(fullDataset.championData);
    const playedIn = (r: Role) =>
        keys.filter((key) => pickrate(key, r) >= minPickrate);

    // The roles whose picks face you all game, as `counterRisk` counts them:
    // your lane, and for a bottom laner both halves of the enemy lane.
    const facedRoles = Object.keys(BLIND_EXPOSURE[role]).map(
        (r) => Number(r) as Role,
    );
    // The ally you do not choose: the other half of the lane, if any.
    const laneMate =
        role === Role.Bottom
            ? Role.Support
            : role === Role.Support
              ? Role.Bottom
              : undefined;

    const attributesOf = (key: string) =>
        dataset.championData[key]?.attributes ??
        fullDataset.championData[key]?.attributes;
    // Some datasets (the elo brackets) carry no champion attributes: a class
    // filter there would leave nobody, so it is dropped and said so
    const hasClasses = playedIn(role).some((key) => attributesOf(key));
    const filterByTag = !!options.tag && hasClasses;
    const candidates = playedIn(role).filter(
        (key) =>
            dataset.championData[key]?.statsByRole[role] &&
            (!filterByTag || attributesOf(key)?.tags.includes(options.tag!)) &&
            (getStats(fullDataset, key, role).games / 30) * 7 >=
                config.minGames,
    );

    // The supports' own strength, as the draft reads it, once each
    const strengths = new Map<string, Component>();
    const supportStrength = (key: string): Component => {
        let own = strengths.get(key);
        if (!own) {
            own =
                laneMate !== undefined &&
                !config.ignoreChampionWinrates &&
                dataset.championData[key]?.statsByRole[laneMate]
                    ? analyzeChampion(
                          dataset,
                          fullDataset,
                          laneMate,
                          key,
                          priors.champion,
                      )
                    : { rating: 0, ratingStdError: 0 };
            strengths.set(key, own);
        }
        return own;
    };

    const next = random(options.seed ?? 7);
    const scores: MainChampionScore[] = [];

    for (const championKey of candidates) {
        const share = pickrate(championKey, role);
        const champion = analyzeChampion(
            dataset,
            fullDataset,
            role,
            championKey,
            priors.champion,
        );
        // As the suggestions do: a rare pick's edge may be its specialists'.
        const kept =
            champion.rating > 0
                ? transferableShare(share, config.pickrateHalf ?? 0)
                : 1;
        const strength = {
            rating: champion.rating * kept,
            ratingStdError: champion.ratingStdError * kept,
        };

        const matchupCell = (enemyRole: Role, enemyKey: string): Cell => {
            const m = analyzeMatchup(
                fullDataset,
                role,
                championKey,
                enemyRole,
                enemyKey,
                matchupPriorGames(priors, role, enemyRole),
            );
            return {
                championKey: enemyKey,
                role: enemyRole,
                weight: pickrate(enemyKey, enemyRole),
                games: m.games,
                rating: m.rating,
                ratingStdError: m.ratingStdError,
            };
        };
        const duoCell = (allyRole: Role, allyKey: string): Cell => {
            const d = analyzeDuo(
                fullDataset,
                role,
                championKey,
                allyRole,
                allyKey,
                priors.duo,
            );
            return {
                championKey: allyKey,
                role: allyRole,
                weight: pickrate(allyKey, allyRole),
                games: d.games,
                rating: d.rating,
                ratingStdError: d.ratingStdError,
            };
        };
        const others = (r: Role) =>
            playedIn(r).filter((key) => key !== championKey);

        const opponents = facedRoles.map((enemyRole) =>
            others(enemyRole).map((key) => matchupCell(enemyRole, key)),
        );
        const opponentShifts = opponents.map((cells) =>
            drawnOverMet(cells, cells),
        );
        const matchups = {
            rating: opponentShifts.reduce((s, m) => s + m.rating, 0),
            ratingStdError: Math.hypot(
                ...opponentShifts.map((m) => m.ratingStdError),
            ),
        };

        const risk = counterRisk(fullDataset, championKey, role, [], config);
        const blind = {
            rating: risk.risk,
            ratingStdError: riskSpread(opponents.flat(), next),
            counters: risk.counters,
        };

        const supports =
            laneMate === undefined
                ? []
                : others(laneMate).map((key) => duoCell(laneMate, key));
        // A support brings its own strength as well as its synergy, and the
        // winrate holds that of the ones met: drawn by pickrate, the
        // difference counts. Measured on 16.24, it moves a marksman by
        // −0.22 to +0.48 pt (Zeri, played with weaker supports than drawn),
        // 0.14 pt standard deviation. The same for the enemy marksman and
        // support is 0.06 and 0.03 pt, left out.
        const withStrength = supports.map((cell) => {
            const own = supportStrength(cell.championKey);
            return {
                ...cell,
                rating: cell.rating + own.rating,
                ratingStdError: Math.hypot(
                    cell.ratingStdError,
                    own.ratingStdError,
                ),
            };
        });
        const supportShift = drawnOverMet(withStrength, withStrength);
        const synergyShift = drawnOverMet(supports, supports);
        const w = normalize(supports.map((s) => s.weight));
        let mean = 0;
        for (let i = 0; i < supports.length; i++) {
            mean += w[i] * supports[i].rating;
        }
        let observed = 0;
        let luckOnly = 0;
        for (let i = 0; i < supports.length; i++) {
            observed += w[i] * (supports[i].rating - mean) ** 2;
            luckOnly += w[i] * supports[i].ratingStdError ** 2;
        }
        const support = {
            rating: supportShift.rating,
            ratingStdError: supportShift.ratingStdError,
            strength: supportShift.rating - synergyShift.rating,
            supports,
            spread: Math.sqrt(Math.max(0, observed - luckOnly)),
        };

        const junglers = others(partnerRole).map((key) =>
            duoCell(partnerRole, key),
        );
        const pool = options.partnerPool?.filter(
            (p) =>
                p.weight > 0 &&
                p.championKey !== championKey &&
                fullDataset.championData[p.championKey],
        );
        const partners = pool?.length
            ? pool.map((p) => ({
                  ...duoCell(partnerRole, p.championKey),
                  weight: p.weight,
              }))
            : junglers;
        const jungleShift = drawnOverMet(partners, junglers);
        const jungle = {
            rating: jungleShift.rating,
            ratingStdError: jungleShift.ratingStdError,
            partners,
        };

        const own = personalRatingAdjustment(
            config.personalStats,
            championKey,
            role,
        );
        const personal = own.rating || own.ratingStdError ? own : undefined;

        // The season, drawn. Each table is moved by its average over what
        // was met, which the strength holds already. The mean of a sum is the
        // sum of the means: the draws add the spread of the drafts, and the
        // bend of the winrate curve.
        const base = strength.rating + (personal?.rating ?? 0);
        const tables = [
            ...opponents.map((cells, i) => ({
                cells,
                shift: opponentShifts[i].baseline,
            })),
            { cells: withStrength, shift: supportShift.baseline },
            { cells: partners, shift: jungleShift.baseline },
        ]
            .filter((t) => t.cells.length)
            .map((t) => ({
                ...t,
                pick: sampler(t.cells.map((c) => c.weight)),
            }));
        const winrates: number[] = [];
        let winrateSum = 0;
        for (let i = 0; i < draws; i++) {
            let rating = base;
            for (const t of tables) {
                rating += t.cells[t.pick(next())].rating - t.shift;
            }
            if (next() < counterChance) rating -= blind.rating;
            const winrate = ratingToWinrate(rating);
            winrates.push(winrate);
            winrateSum += winrate;
        }
        winrates.sort((a, b) => a - b);

        const seasonRating =
            strength.rating +
            matchups.rating +
            support.rating +
            jungle.rating -
            counterChance * blind.rating +
            (personal?.rating ?? 0);
        const seasonStdError = Math.hypot(
            strength.ratingStdError,
            matchups.ratingStdError,
            support.ratingStdError,
            jungle.ratingStdError,
            counterChance * blind.ratingStdError,
            personal?.ratingStdError ?? 0,
        );
        const winrate =
            draws > 0 ? winrateSum / draws : ratingToWinrate(seasonRating);
        // The interval is the rating's, moved onto the drawn winrate.
        const offset = winrate - ratingToWinrate(seasonRating);
        const quantile = (p: number) =>
            winrates.length
                ? winrates[Math.floor(p * (winrates.length - 1))]
                : winrate;

        scores.push({
            championKey,
            pickrate: share,
            games: getStats(fullDataset, championKey, role).games,
            strength,
            matchups,
            blind,
            support,
            jungle,
            personal,
            scaling: scalingOf(fullDataset, championKey, role),
            season: {
                winrate,
                low:
                    ratingToWinrate(seasonRating - Z90 * seasonStdError) +
                    offset,
                high:
                    ratingToWinrate(seasonRating + Z90 * seasonStdError) +
                    offset,
                rating: seasonRating,
                ratingStdError: seasonStdError,
                draftLow: quantile(0.1),
                draftHigh: quantile(0.9),
            },
            tiedWithFirst: false,
        });
    }

    scores.sort((a, b) => b.season.winrate - a.season.winrate);
    let tiedAtTop = 0;
    const first = scores[0];
    if (!first)
        return { champions: scores, tiedAtTop, counterChance, hasClasses };
    for (const score of scores) {
        const gap = first.season.rating - score.season.rating;
        const error = Math.hypot(
            first.season.ratingStdError,
            score.season.ratingStdError,
        );
        score.tiedWithFirst = gap <= Z90 * error;
        if (score.tiedWithFirst) tiedAtTop++;
    }

    return { champions: scores, tiedAtTop, counterChance, hasClasses };
}
