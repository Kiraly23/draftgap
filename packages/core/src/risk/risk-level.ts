export const RiskLevel = [
    "very-low",
    "low",
    "medium",
    "high",
    "very-high",
] as const;

export type RiskLevel = (typeof RiskLevel)[number];

export const displayNameByRiskLevel: Record<RiskLevel, string> = {
    "very-low": "Very Low",
    low: "Low",
    medium: "Medium",
    high: "High",
    "very-high": "Very High",
};

export const priorGamesByRiskLevel: Record<RiskLevel, number> = {
    "very-low": 3000,
    low: 2000,
    medium: 1000,
    high: 500,
    "very-high": 250,
};

export type PriorGames = {
    champion: number;
    /** Ally pairs. */
    duo: number;
    /** Facing the same role: the lane opponent you spend the game next to. */
    laneMatchup: number;
    /** Facing a different role, where the two rarely interact directly. */
    crossMatchup: number;
};

/**
 * Datasets published before lane and cross matchups were told apart carry a
 * single `matchup` value, which stands in for both.
 */
export type PublishedPriorGames = Partial<PriorGames> & { matchup?: number };

export function resolvePublishedPriorGames(
    published: PublishedPriorGames | undefined,
    reference: PriorGames = REFERENCE_PRIOR_GAMES,
): PriorGames {
    return {
        champion: published?.champion ?? reference.champion,
        duo: published?.duo ?? reference.duo,
        laneMatchup:
            published?.laneMatchup ??
            published?.matchup ??
            reference.laneMatchup,
        crossMatchup:
            published?.crossMatchup ??
            published?.matchup ??
            reference.crossMatchup,
    };
}

/**
 * How many games of prior each kind of effect is worth, at medium risk.
 *
 * These are not arbitrary. For a normal-normal model the Bayes-optimal prior is
 * the ratio of per-game sampling variance to the true spread of the effect, and
 * both are measurable from the dataset: subtract the computable sampling noise
 * from the observed spread and what remains is the real variation.
 *
 * Measured on emerald_plus (30 days), cells with 200+ games:
 *
 *   lane matchup   true spread 2.05 winrate points, 51% of the observed variation
 *   cross matchup  true spread 1.22 winrate points, 27%
 *   duo            true spread 0.82 winrate points, 14%
 *
 * The three differ enough that a single prior mistreated all of them. A lane
 * opponent is faced for the whole game, and the effect is nearly twice as
 * strong and twice as trustworthy as a top against a support who barely meet;
 * summing all 25 matchups at one weight over-shrank the best signal available
 * and under-shrank the worst.
 *
 * The champion figure is not derived the same way: `analyzeChampion` does not
 * shrink towards 50%, it blends the current patch with the champion's own
 * 30-day winrate. That is a recency tradeoff rather than a shrinkage, so it
 * keeps the historical value until it is calibrated on its own terms.
 */
export const REFERENCE_PRIOR_GAMES: PriorGames = {
    champion: 1000,
    duo: 3700,
    laneMatchup: 590,
    crossMatchup: 1670,
};

/**
 * Risk scales the reference priors rather than replacing them, so moving the
 * slider keeps the balance between the three kinds of effect intact.
 */
export const priorMultiplierByRiskLevel: Record<RiskLevel, number> = {
    "very-low": 3,
    low: 2,
    medium: 1,
    high: 0.5,
    "very-high": 0.25,
};

export function getPriorGames(
    riskLevel: RiskLevel,
    reference: PriorGames = REFERENCE_PRIOR_GAMES,
): PriorGames {
    const multiplier = priorMultiplierByRiskLevel[riskLevel];

    return {
        champion: reference.champion * multiplier,
        duo: reference.duo * multiplier,
        laneMatchup: reference.laneMatchup * multiplier,
        crossMatchup: reference.crossMatchup * multiplier,
    };
}

export const buildPriorGamesByRiskLevel: Record<RiskLevel, number> = {
    "very-low": 3000,
    low: 2000,
    medium: 1000,
    high: 750,
    "very-high": 500,
};
