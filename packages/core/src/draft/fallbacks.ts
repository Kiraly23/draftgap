import type { Dataset } from "../models/dataset/Dataset";
import type { Role } from "../models/Role";
import { ratingToWinrate } from "../rating/ratings";
import {
    type AnalyzeDraftConfig,
    analyzeMatchup,
    matchupPriorGames,
    resolvePriorGames,
    resolveWeights,
} from "./analysis";
import type { Advice } from "./recommendation";
import type { Suggestion } from "./suggestions";

type Opponent = {
    championKey: string;
    role: Role;
    /** Conditional on seeing this champion, before its role is known. */
    roles?: { role: Role; probability: number }[];
};

/** Rate an observed champion once, even if it can fill either bot lane role. */
export function matchupShift(fullDataset: Dataset, config: AnalyzeDraftConfig) {
    const priors = resolvePriorGames(config);
    const weight = resolveWeights(config).matchup;
    return (row: Suggestion, opponent: Opponent) => {
        let rating = 0;
        let second = 0;
        for (const { role, probability } of opponent.roles ?? [{ role: opponent.role, probability: 1 }]) {
            const m = analyzeMatchup(
                fullDataset, row.role, row.championKey, role, opponent.championKey,
                matchupPriorGames(priors, row.role, role),
            );
            rating += probability * m.rating;
            second += probability * (m.ratingStdError ** 2 + m.rating ** 2);
        }
        return {
            rating: weight * rating,
            variance: weight ** 2 * Math.max(0, second - rating ** 2),
        };
    };
}

/**
 * The same rows once an opponent has shown a champion. Scores add up, so only
 * the matchup of each row against it changes: what it does to the rest of your
 * team is the same for every pick, and is left out.
 */
export function facing(
    rows: Suggestion[],
    fullDataset: Dataset,
    opponent: Opponent,
    config: AnalyzeDraftConfig,
): Suggestion[] {
    const shift = matchupShift(fullDataset, config);
    return rows
        .filter((row) => row.championKey !== opponent.championKey)
        .map((row) => {
            const { rating, variance } = shift(row, opponent);
            const { draftResult } = row;
            const totalRating = draftResult.totalRating + rating;
            return {
                ...row,
                draftResult: {
                    ...draftResult,
                    totalRating,
                    ratingStdError: Math.sqrt(
                        draftResult.ratingStdError ** 2 + variance,
                    ),
                    winrate: ratingToWinrate(totalRating),
                },
                effects: row.effects?.map((e) => ({
                    ...e,
                    rating: e.rating + rating,
                    variance: e.variance + variance,
                    // Each part no longer adds up to the whole
                    terms: undefined,
                })),
            };
        });
}

export type Outcome = {
    pick?: Advice;
    /** What `recommend` allows to stay on: ties, within the mastery cap. */
    keepable: ReadonlySet<string>;
    outside: boolean;
};
export type Fallback = {
    /** A ban, the enemy taking your pick, or the enemy showing a counter. */
    when: "gone" | "taken" | "countered";
    /** The same advice holds for both a ban and an enemy pick. */
    alsoTaken?: boolean;
    /** The champion that triggers it. */
    championKey: string;
    /** What to play then, or your plan itself when it still holds. */
    instead: string;
    holds: boolean;
    outside: boolean;
};

/**
 * What to play when the plan falls through: if it is taken or banned, and if
 * one of its counters shows up. Each case is the advice itself, asked again.
 *
 * `before` is what was told last time: it stays while the rules of the advice
 * allow it, mastery cap included, so that the plan does not change for no reason.
 */
export function fallbacks(options: {
    planned: string;
    counters: string[];
    /** The advice if your plan is banned. */
    gone: () => Outcome;
    /** Recomputed with your champion on the other team, if possible. */
    taken?: () => Outcome | undefined;
    /** The advice facing a counter; nothing when its role is unknown. */
    countered: (championKey: string) => Outcome | undefined;
    before?: Fallback[];
}): Fallback[] {
    const { planned, counters, gone, countered, before = [] } = options;
    const settle = (
        when: Fallback["when"],
        championKey: string,
        outcome?: Outcome,
    ): Fallback[] => {
        if (!outcome?.pick) return [];
        const { keepable, outside } = outcome;
        const best = outcome.pick.suggestion.championKey;
        const last = before.find(
            (f) =>
                f.championKey === championKey &&
                (f.when === when || (when === "taken" && f.alsoTaken)),
        )?.instead;
        const good = (key?: string): key is string =>
            key !== undefined && (key === best || keepable.has(key));
        // The plan first: no reason to leave it while it is allowed
        const instead =
            when === "countered" && good(planned)
                ? planned
                : good(last)
                  ? last
                  : best;
        return [
            { when, championKey, instead, holds: instead === planned, outside },
        ];
    };
    const plans = settle("gone", planned, gone());
    const [taken] = settle("taken", planned, options.taken?.());
    if (taken) {
        const ban = plans[0];
        if (ban && ban.instead === taken.instead && ban.outside === taken.outside)
            ban.alsoTaken = true;
        else plans.push(taken);
    }
    // Keep at most three rows, including the worst counter when both plans differ.
    for (const key of counters) {
        if (plans.length >= 3) break;
        plans.push(...settle("countered", key, countered(key)));
    }
    return plans;
}
