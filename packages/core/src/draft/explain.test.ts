import { describe, expect, it } from "bun:test";
import { Role } from "../models/Role";
import { explainSuggestion, thinnestPairingSample } from "./explain";
import { Suggestion } from "./suggestions";

const championResult = (championKey: string, role: Role, rating: number) => ({
    championKey,
    role,
    rating,
    wins: 500,
    games: 1000,
    ratingStdError: 1,
});

const pairResult = (
    championKeyA: string,
    roleA: Role,
    championKeyB: string,
    roleB: Role,
    rating: number,
) => ({
    championKeyA,
    roleA,
    championKeyB,
    roleB,
    rating,
    wins: 100,
    games: 200,
    ratingStdError: 1,
});

/** A candidate (Top, "cand") alongside a locked-in ally and two enemies. */
function createSuggestion(): Suggestion {
    return {
        championKey: "cand",
        role: Role.Top,
        draftResult: {
            allyChampionRating: {
                championResults: [
                    championResult("ally", Role.Jungle, 5),
                    championResult("cand", Role.Top, 12),
                ],
                totalRating: 17,
                ratingVariance: 2,
            },
            enemyChampionRating: {
                championResults: [],
                totalRating: 0,
                ratingVariance: 0,
            },
            allyDuoRating: {
                duoResults: [
                    pairResult("ally", Role.Jungle, "cand", Role.Top, 3),
                ],
                totalRating: 3,
                ratingVariance: 1,
            },
            enemyDuoRating: {
                duoResults: [],
                totalRating: 0,
                ratingVariance: 0,
            },
            matchupRating: {
                matchupResults: [
                    // The candidate's own matchups
                    pairResult("cand", Role.Top, "foe1", Role.Top, 20),
                    pairResult("cand", Role.Top, "foe2", Role.Middle, -8),
                    // A team-mate's matchup: same for every candidate
                    pairResult("ally", Role.Jungle, "foe1", Role.Top, 30),
                ],
                totalRating: 42,
                ratingVariance: 3,
            },
            totalRating: 62,
            winrate: 0.58,
            ratingStdError: 2,
            winrateStdError: 0.02,
        },
    };
}

describe("explainSuggestion", () => {
    it("ranks the terms by how much they move the score", () => {
        const reasons = explainSuggestion(createSuggestion());

        expect(reasons.map((r) => r.rating)).toEqual([20, 12, -8, 3]);
    });

    it("keeps a bad matchup, which is as worth knowing as a good one", () => {
        const reasons = explainSuggestion(createSuggestion());
        const bad = reasons.find((r) => r.rating < 0);

        expect(bad).toBeDefined();
        expect(bad!.kind).toBe("matchup");
        expect((bad as { otherChampionKey: string }).otherChampionKey).toBe(
            "foe2",
        );
    });

    it("ignores terms that do not involve the suggested champion", () => {
        const reasons = explainSuggestion(createSuggestion(), { limit: 10 });

        // The team-mate's own matchup contributes to every candidate equally
        expect(reasons).toHaveLength(4);
        expect(reasons.some((r) => r.rating === 30)).toBe(false);
    });

    it("names the other side of a duo whichever way round it is stored", () => {
        const reasons = explainSuggestion(createSuggestion(), { limit: 10 });
        const duo = reasons.find((r) => r.kind === "duo");

        expect(duo).toBeDefined();
        expect((duo as { otherChampionKey: string }).otherChampionKey).toBe(
            "ally",
        );
        expect((duo as { otherRole: Role }).otherRole).toBe(Role.Jungle);
    });

    it("reports the champion's own strength separately", () => {
        const reasons = explainSuggestion(createSuggestion(), { limit: 10 });
        const champion = reasons.find((r) => r.kind === "champion");

        expect(champion).toBeDefined();
        expect(champion!.rating).toBe(12);
    });

    it("honours the limit", () => {
        expect(
            explainSuggestion(createSuggestion(), { limit: 2 }),
        ).toHaveLength(2);
    });
});

describe("thinnestPairingSample", () => {
    it("reports the sparsest pairing and how many there are", () => {
        const sample = thinnestPairingSample(createSuggestion())!;

        // Two matchups and one duo, all at 200 games in the fixture
        expect(sample.pairings).toBe(3);
        expect(sample.games).toBe(200);
    });

    it("returns nothing when no champion is picked yet", () => {
        const suggestion = createSuggestion();
        suggestion.draftResult.matchupRating.matchupResults = [];
        suggestion.draftResult.allyDuoRating.duoResults = [];

        expect(thinnestPairingSample(suggestion)).toBeUndefined();
    });

    it("is bounded by the weakest pairing, not the average", () => {
        const suggestion = createSuggestion();
        suggestion.draftResult.matchupRating.matchupResults[0].games = 12;

        expect(thinnestPairingSample(suggestion)!.games).toBe(12);
    });
});
