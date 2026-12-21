import {
    analyzeDraft,
    DEFAULT_TERM_WEIGHTS,
    type AnalyzeDraftConfig,
    type TermWeights,
} from "../draft/analysis";
import type { WeightedTeamComp } from "../draft/team-comp";
import type { Dataset } from "../models/dataset/Dataset";
import { ratingToWinrate } from "../rating/ratings";
import { calibrationBins, logLoss, summarizePredictions } from "./metrics";

export type Sample = {
    id: string;
    at: number;
    won: boolean;
    terms: TermWeights;
};

const blocks = ["champion", "duo", "matchup"] as const;
const initial = () => ({ ...DEFAULT_TERM_WEIGHTS });
const zero = () => ({ champion: 0, duo: 0, matchup: 0 });

/** Sufficient statistics for reweighting, computed before the outcome is known.
 * Match the app's mean rating over role assignments, including flex picks.
 * The breakdown displayed for the most likely comp alone would be biased. */
export function draftTerms(
    patch: Dataset,
    full: Dataset,
    allies: WeightedTeamComp[],
    enemies: WeightedTeamComp[],
    config: AnalyzeDraftConfig,
) {
    const terms = zero();
    let mass = 0;
    for (const a of allies) {
        for (const b of enemies) {
            const w = a.probability * b.probability;
            if (!(w > 0)) continue;
            const r = analyzeDraft(patch, full, a.comp, b.comp, {
                ...config, priorGames: config.priorGames ?? full.priorGames,
            });
            terms.champion += w *
                (r.allyChampionRating.totalRating - r.enemyChampionRating.totalRating);
            terms.duo += w * (r.allyDuoRating.totalRating - r.enemyDuoRating.totalRating);
            terms.matchup += w * r.matchupRating.totalRating;
            mass += w;
        }
    }
    if (!mass) return;
    for (const key of blocks) terms[key] /= mass;
    if (blocks.every((k) => Number.isFinite(terms[k]))) return terms;
}

export const predict = (terms: TermWeights, weights: TermWeights) =>
    ratingToWinrate(terms.champion * weights.champion +
        terms.duo * weights.duo + terms.matchup * weights.matchup);

const day = (at: number) => Math.floor(at / 86_400_000);

export function splitDays(input: Sample[]) {
    const rows = [...input].sort((a, b) => a.at - b.at);
    const ids = new Set<string>();
    for (const row of rows) {
        if (!row.id || ids.has(row.id)) throw new Error("Missing or repeated match ID");
        if (!Number.isSafeInteger(row.at) || row.at <= 0 ||
            typeof row.won !== "boolean" ||
            !blocks.every((k) => Number.isFinite(row.terms?.[k])))
            throw new Error("Invalid time, outcome or draft terms");
        ids.add(row.id);
    }
    const days = [...new Set(rows.map((r) => day(r.at)))];
    if (days.length < 3)
        throw new Error("Need at least three distinct UTC match days for train, validation and test");
    const i = Math.max(1, Math.min(days.length - 2, Math.floor(days.length * 0.6)));
    const j = Math.max(i + 1, Math.min(days.length - 1, Math.floor(days.length * 0.8)));
    const validationStart = days[i]!;
    const testStart = days[j]!;
    return {
        train: rows.filter((r) => day(r.at) < validationStart),
        validation: rows.filter((r) => day(r.at) >= validationStart && day(r.at) < testStart),
        test: rows.filter((r) => day(r.at) >= testStart),
    };
}

type Model = { name: string; weights: TermWeights } | { name: string; constant: number };
const forecasts = (rows: Sample[], model: Model) =>
    rows.map(({ terms, won }) => ({
        predicted: "constant" in model ? model.constant : predict(terms, model.weights),
        won,
    }));

/** Exhaustively evaluate the small grid using cached terms. Prefer defaults on ties. */
function grid(train: Sample[]) {
    const values = [1, 0.75, 0.5, 0.25, 0, 1.25];
    let best = Infinity;
    let weights = initial();
    for (const champion of values)
        for (const duo of values)
            for (const matchup of values) {
                const trial = { champion, duo, matchup };
                const score = logLoss(forecasts(train, { name: "grid", weights: trial }));
                if (score < best) {
                    best = score;
                    weights = trial;
                }
            }
    return weights;
}

/** Logistic regression on rating blocks. Penalty = 2 * ||weights - 1||².
 * The inverse upper bound on the Hessian norm keeps the step size stable. */
function ridge(train: Sample[]) {
    const scale = Math.LN10 / 400;
    const weights = initial();
    const bound = 4 + train.reduce((sum, { terms }) =>
        sum + blocks.reduce((s, k) => s + (scale * terms[k]) ** 2 / 4, 0), 0);
    for (let pass = 0; pass < 500; pass++) {
        const g = zero();
        for (const { terms, won } of train) {
            const residual = predict(terms, weights) - Number(won);
            for (const k of blocks) g[k] += scale * terms[k] * residual;
        }
        let maxStep = 0;
        for (const k of blocks) {
            const step = (g[k] + 4 * (weights[k] - 1)) / bound;
            weights[k] -= step;
            maxStep = Math.max(maxStep, Math.abs(step));
        }
        if (maxStep < 1e-8) break;
    }
    return weights;
}

function evaluate(rows: Sample[], model: Model) {
    const predictions = forecasts(rows, model);
    return {
        ...model,
        ...summarizePredictions(predictions),
        bins: calibrationBins(predictions, 20).filter((b) => b.count),
    };
}

/** Paired loss difference. Resample whole UTC days to keep sessions together.
 * With too few days, omit the interval instead of reporting false precision. */
function pairedLoss(test: Sample[], model: Model, reference: Model) {
    const a = forecasts(test, model);
    const b = forecasts(test, reference);
    const grouped = new Map<number, { sum: number; count: number }>();
    test.forEach((r, i) => {
        const k = day(r.at);
        const block = grouped.get(k) ?? { sum: 0, count: 0 };
        block.sum += logLoss([a[i]!]) - logLoss([b[i]!]);
        block.count++;
        grouped.set(k, block);
    });
    const days = [...grouped.values()];
    const delta = logLoss(a) - logLoss(b);
    if (days.length < MIN_TEST_DAYS) return { delta, days: days.length, interval95: null };
    let state = 3130;
    const draws = Array.from({ length: 2000 }, () => {
        let sum = 0;
        let count = 0;
        for (let i = 0; i < days.length; i++) {
            state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
            const sample = days[Math.floor(state / 4294967296 * days.length)]!;
            sum += sample.sum;
            count += sample.count;
        }
        return sum / count;
    }).sort((a, b) => a - b);
    return { delta, days: days.length, interval95: [draws[49], draws[1949]] };
}

/** Test days it takes before the interval means anything. */
export const MIN_TEST_DAYS = 10;

/**
 * What the test period says about the model picked on validation against the
 * fixed weights the app ships. Lower log loss is better, so an interval
 * entirely below zero means the picked model did better on games it never
 * saw. One that straddles zero means the data cannot tell them apart.
 */
export type Verdict =
    | "same-model"
    | "too-few-days"
    | "better"
    | "worse"
    | "no-difference";

export function verdictOf(
    selected: string,
    fixed: string,
    paired: { days: number; interval95: number[] | null },
): Verdict {
    if (selected === fixed) return "same-model";
    if (!paired.interval95 || paired.days < MIN_TEST_DAYS) return "too-few-days";
    const [low, high] = paired.interval95 as [number, number];
    if (high < 0) return "better";
    if (low > 0) return "worse";
    return "no-difference";
}

export function evaluateChronologically(input: Sample[]) {
    const { train, validation, test } = splitDays(input);
    const base = { name: "fixed", weights: initial() };
    const models: Model[] = [
        base,
        { name: "flat", constant: 0.5 },
        { name: "historicalSide", constant: train.filter((r) => r.won).length / train.length },
        { name: "championsOnly", weights: { ...zero(), champion: 1 } },
        { name: "withoutDuo", weights: { ...initial(), duo: 0 } },
        { name: "withoutMatchup", weights: { ...initial(), matchup: 0 } },
        { name: "grid", weights: grid(train) },
        { name: "ridge", weights: ridge(train) },
    ];
    const scores = models.map((model) => evaluate(validation, model));
    const selected = scores.reduce((a, b) => b.logLoss < a.logLoss ? b : a);
    const range = (rows: Sample[]) => ({
        count: rows.length, from: new Date(rows[0]!.at).toISOString(),
        to: new Date(rows[rows.length - 1]!.at).toISOString(),
    });
    const paired = pairedLoss(test, selected, base);
    return {
        windows: { train: range(train), validation: range(validation), test: range(test) },
        validation: scores,
        selectedOnValidation: selected.name,
        heldOut: models.map((model) => evaluate(test, model)),
        selectedMinusFixedLogLoss: paired,
        verdict: {
            selected: selected.name,
            testGames: test.length,
            testDays: paired.days,
            result: verdictOf(selected.name, base.name, paired),
        },
    };
}
