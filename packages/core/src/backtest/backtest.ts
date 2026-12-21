import { Role } from "../models/Role";
import { Dataset } from "../models/dataset/Dataset";
import {
    AnalyzeDraftConfig,
    analyzeDraft,
    DEFAULT_TERM_WEIGHTS,
    TermWeights,
} from "../draft/analysis";
import { Prediction, summarizePredictions } from "./metrics";

/** One finished game, reduced to the draft and who won. */
export type BacktestDraft = {
    /** Champion key per role for the team the outcome refers to. */
    allyTeam: Partial<Record<Role, string>>;
    enemyTeam: Partial<Record<Role, string>>;
    allyWon: boolean;
};

const toMap = (team: Partial<Record<Role, string>>) => {
    const map = new Map<Role, string>();
    for (const [role, championKey] of Object.entries(team)) {
        if (championKey) map.set(Number(role) as Role, championKey);
    }
    return map;
};

/**
 * Score a set of games. The caller must enforce historical availability.
 *
 * The datasets must cover the patch the games were played on: scoring old
 * drafts with today's winrates measures patch drift, not the model.
 */
export function backtest(
    dataset: Dataset,
    synergyMatchupDataset: Dataset,
    drafts: BacktestDraft[],
    config: AnalyzeDraftConfig,
) {
    const predictions: Prediction[] = drafts.map((draft) => ({
        predicted: analyzeDraft(
            dataset,
            synergyMatchupDataset,
            toMap(draft.allyTeam),
            toMap(draft.enemyTeam),
            { ...config, priorGames: config.priorGames ?? synergyMatchupDataset.priorGames },
        ).winrate,
        won: draft.allyWon,
    }));

    return { predictions, ...summarizePredictions(predictions) };
}

/**
 * Fit one coefficient per block of terms. Training scores only.
 * Use evaluateChronologically for model selection and reporting.
 *
 * This is the point of the harness: champion, duo and matchup effects are each
 * summed as if independent, and how much that overstates them differs by block
 * — duo effects in particular are both smaller and noisier than matchups. There
 * is no way to guess the right values, so they are measured.
 *
 * A full grid over three coefficients is wasteful, so this walks one at a time
 * and repeats until nothing moves. The surface is smooth and shallow, which
 * makes coordinate descent enough; a flat result is itself informative and
 * means the correction does not matter for your data.
 */
export function fitTermWeights(
    dataset: Dataset,
    synergyMatchupDataset: Dataset,
    drafts: BacktestDraft[],
    config: AnalyzeDraftConfig,
    {
        candidates = [0, 0.25, 0.5, 0.75, 1, 1.25],
        passes = 3,
    }: { candidates?: number[]; passes?: number } = {},
) {
    const score = (weights: TermWeights) => {
        const { predictions: _predictions, ...summary } = backtest(
            dataset,
            synergyMatchupDataset,
            drafts,
            { ...config, weights },
        );
        return summary;
    };

    const blocks: (keyof TermWeights)[] = ["champion", "duo", "matchup"];
    let weights: TermWeights = { ...DEFAULT_TERM_WEIGHTS, ...config.weights };
    let best = score(weights);
    const baseline = best;
    const trail: { weights: TermWeights; logLoss: number }[] = [];

    for (let pass = 0; pass < passes; pass++) {
        let improved = false;

        for (const block of blocks) {
            for (const candidate of candidates) {
                if (candidate === weights[block]) continue;

                const trial = { ...weights, [block]: candidate };
                const summary = score(trial);
                trail.push({ weights: trial, logLoss: summary.logLoss });

                if (summary.logLoss < best.logLoss) {
                    best = summary;
                    weights = trial;
                    improved = true;
                }
            }
        }

        if (!improved) break;
    }

    return { weights, best, baseline, trail };
}
