import { describe, expect, it } from "bun:test";
import { Role } from "../models/Role";
import { winrateToRating } from "../rating/ratings";
import { ratingToTier, suggestionTier, TIERS } from "./tier";
import { Suggestion } from "./suggestions";

const at = (winrate: number) => ratingToTier(winrateToRating(winrate));

/** A candidate whose own term sits at `winrate`, in a draft that is going badly. */
function createSuggestion(winrate: number): Suggestion {
    return {
        championKey: "cand",
        role: Role.Top,
        draftResult: {
            allyChampionRating: {
                championResults: [
                    {
                        championKey: "ally",
                        role: Role.Jungle,
                        rating: 5,
                        wins: 500,
                        games: 1000,
                        ratingStdError: 1,
                    },
                    {
                        championKey: "cand",
                        role: Role.Top,
                        rating: winrateToRating(winrate),
                        wins: 500,
                        games: 1000,
                        ratingStdError: 1,
                    },
                ],
                totalRating: 0,
                ratingVariance: 0,
            },
            enemyChampionRating: {
                championResults: [],
                totalRating: 0,
                ratingVariance: 0,
            },
            allyDuoRating: {
                duoResults: [],
                totalRating: 0,
                ratingVariance: 0,
            },
            enemyDuoRating: {
                duoResults: [],
                totalRating: 0,
                ratingVariance: 0,
            },
            matchupRating: {
                matchupResults: [],
                totalRating: -80,
                ratingVariance: 0,
            },
            totalRating: -80,
            winrate: 0.39,
            ratingStdError: 2,
            winrateStdError: 0.02,
        },
    };
}

describe("ratingToTier", () => {
    it("grades an average champion in the middle of the scale", () => {
        expect(at(0.5)).toBe("B+");
    });

    it("never runs out of tiers, however extreme the rating", () => {
        expect(at(0.99)).toBe("S+");
        expect(at(0.01)).toBe("D-");
        expect(TIERS).toContain(at(0.5));
    });

    it("is monotone: a better champion never gets a worse tier", () => {
        let previous: number = TIERS.length;

        for (let winrate = 0.38; winrate <= 0.58; winrate += 0.002) {
            const rank = TIERS.indexOf(at(winrate));

            expect(rank).toBeLessThanOrEqual(previous);
            previous = rank;
        }
    });

    it("puts a boundary winrate in the tier it opens, not the one below", () => {
        // The table is written as a minimum, so 53.0% is S+ and a hair under is not
        expect(at(0.53)).toBe("S+");
        expect(at(0.5299)).toBe("S");
    });

    it("separates two champions half a winrate point apart", () => {
        // A step is about one standard error, so neighbouring tiers stay meaningful
        expect(at(0.515)).not.toBe(at(0.51));
    });
});

describe("suggestionTier", () => {
    it("grades the champion alone, ignoring how the draft is going", () => {
        // The fixture's draft is a disaster at 39% overall
        expect(suggestionTier(createSuggestion(0.532))).toBe("S+");
    });

    it("has nothing to grade when champion winrates are switched off", () => {
        const suggestion = createSuggestion(0.53);
        suggestion.draftResult.allyChampionRating.championResults = [];

        expect(suggestionTier(suggestion)).toBeUndefined();
    });

    it("grades the candidate rather than a team-mate", () => {
        const suggestion = createSuggestion(0.47);

        // The ally sits at +5 rating, well above the candidate
        expect(suggestionTier(suggestion)).toBe("C");
    });
});
