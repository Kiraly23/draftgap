import { describe, expect, it } from "bun:test";
import { estimatePriorGames } from "./empirical-prior";
import { ratingToWinrate } from "../rating/ratings";
import { Dataset } from "../models/dataset/Dataset";
import { ChampionData } from "../models/dataset/ChampionData";
import { defaultChampionRoleData } from "../models/dataset/ChampionRoleData";
import { ROLES } from "../models/Role";

// mulberry32. A plain LCG is not good enough here: consecutive pairs fall on
// lattice planes, which Box-Muller turns into a few percent of spurious
// variance — exactly the quantity under test.
function createRandom(seed: number) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** Box-Muller, so the true effects really are normally distributed. */
function createNormal(seed: number) {
    const random = createRandom(seed);
    return () => {
        const u = Math.max(random(), 1e-12);
        return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random());
    };
}

const CHAMPION_COUNT = 15;
const GAMES_PER_CELL = 500;

/**
 * A dataset where the true spread of matchup and duo effects is known, so the
 * estimator can be checked against the answer it is supposed to find.
 *
 * Every champion sits at exactly 50%, which makes the expected rating of any
 * pairing zero and the observed delta the effect itself plus sampling noise.
 */
function createDatasetWithKnownSpread(
    trueSpreadRatingPoints: number,
    seed: number,
): Dataset {
    const normal = createNormal(seed);
    const random = createRandom(seed + 1);
    const keys = Array.from({ length: CHAMPION_COUNT }, (_, i) =>
        String(i + 1),
    );
    const championData: Record<string, ChampionData> = {};

    // Normal approximation to the binomial: exact enough at 500 games
    const sampleWins = (winrate: number, games: number) => {
        const noise =
            Math.sqrt(games * winrate * (1 - winrate)) *
            Math.sqrt(-2 * Math.log(Math.max(random(), 1e-12))) *
            Math.cos(2 * Math.PI * random());
        return Math.min(
            games - 1,
            Math.max(1, Math.round(games * winrate + noise)),
        );
    };

    for (const key of keys) {
        const statsByRole = {} as ChampionData["statsByRole"];

        for (const role of ROLES) {
            const roleData = defaultChampionRoleData();
            // Big and exactly balanced, so base ratings carry no noise
            roleData.games = 200000;
            roleData.wins = 100000;

            for (const otherRole of ROLES) {
                for (const otherKey of keys) {
                    if (otherKey === key) continue;

                    const cell = () => {
                        const trueWinrate = ratingToWinrate(
                            normal() * trueSpreadRatingPoints,
                        );
                        return {
                            championKey: otherKey,
                            games: GAMES_PER_CELL,
                            wins: sampleWins(trueWinrate, GAMES_PER_CELL),
                        };
                    };

                    roleData.matchup[otherRole][otherKey] = cell();
                    roleData.synergy[otherRole][otherKey] = cell();
                }
            }

            statsByRole[role] = roleData;
        }

        championData[key] = {
            id: `Champion${key}`,
            key,
            name: `Champion ${key}`,
            i18n: {},
            statsByRole,
        };
    }

    return {
        version: "test",
        date: new Date(0).toISOString(),
        championData,
        itemData: {},
        runeData: {},
        runePathData: {},
        statShardData: {},
        summonerSpellData: {},
    };
}

// prior = per-game sampling variance / true variance, at a 50% winrate
const expectedPrior = (spread: number) =>
    (400 / Math.LN10) ** 2 / 0.25 / spread ** 2;

describe("estimatePriorGames", () => {
    it("recovers a known spread of effects", () => {
        const spread = 20;
        const { laneMatchup: matchup, duo } = estimatePriorGames(
            createDatasetWithKnownSpread(spread, 7),
        );

        expect(matchup).toBeDefined();
        expect(duo).toBeDefined();
        // Within 25%: the estimator subtracts two noisy quantities
        expect(matchup!.trueSpread).toBeGreaterThan(spread * 0.75);
        expect(matchup!.trueSpread).toBeLessThan(spread * 1.25);
        expect(matchup!.priorGames).toBeGreaterThan(
            expectedPrior(spread) * 0.6,
        );
        expect(matchup!.priorGames).toBeLessThan(expectedPrior(spread) * 1.7);
    });

    it("asks for a stronger prior when the real effect is smaller", () => {
        const wide = estimatePriorGames(createDatasetWithKnownSpread(20, 11));
        const narrow = estimatePriorGames(createDatasetWithKnownSpread(8, 11));

        expect(narrow.laneMatchup!.trueSpread).toBeLessThan(
            wide.laneMatchup!.trueSpread,
        );
        expect(narrow.priorGames.laneMatchup!).toBeGreaterThan(
            wide.priorGames.laneMatchup!,
        );
    });

    it("reports how much of the observed spread is real", () => {
        const { laneMatchup: matchup } = estimatePriorGames(
            createDatasetWithKnownSpread(20, 3),
        );
        expect(matchup!.signalShare).toBeGreaterThan(0);
        expect(matchup!.signalShare).toBeLessThanOrEqual(1);
    });

    it("finds nothing when the effects are pure noise", () => {
        // Every cell has the same true winrate, so all spread is sampling noise
        const { priorGames, laneMatchup: matchup } = estimatePriorGames(
            createDatasetWithKnownSpread(0, 5),
        );
        expect(matchup).toBeUndefined();
        expect(priorGames.laneMatchup).toBeUndefined();
    });

    it("leaves only a small residual on data with no effect", () => {
        // The noise term is an approximation, so it never subtracts quite all
        // of the noise. This pins how much it leaves behind, since that residual
        // is what the signal floor has to clear.
        const { laneMatchup: matchup } = estimatePriorGames(
            createDatasetWithKnownSpread(0, 5),
            { minSignalShare: 0 },
        );
        expect(matchup!.signalShare).toBeLessThan(0.05);
    });

    it("returns nothing on a dataset stripped of matchup data", () => {
        const dataset = createDatasetWithKnownSpread(20, 9);
        for (const champion of Object.values(dataset.championData)) {
            for (const role of ROLES) {
                champion.statsByRole[role].matchup = {} as never;
                champion.statsByRole[role].synergy = {} as never;
            }
        }

        const { priorGames } = estimatePriorGames(dataset);
        expect(priorGames.laneMatchup).toBeUndefined();
        expect(priorGames.duo).toBeUndefined();
    });

    it("never returns a prior outside its bounds", () => {
        const { priorGames } = estimatePriorGames(
            createDatasetWithKnownSpread(1, 13),
            { bounds: { min: 100, max: 5000 } },
        );
        if (priorGames.laneMatchup !== undefined) {
            expect(priorGames.laneMatchup).toBeLessThanOrEqual(5000);
            expect(priorGames.laneMatchup).toBeGreaterThanOrEqual(100);
        }
    });
});
