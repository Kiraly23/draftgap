import { describe, expect, it } from "bun:test";
import { analyzeChampion } from "./analysis";
import { Dataset } from "../models/dataset/Dataset";
import { ChampionData } from "../models/dataset/ChampionData";
import { defaultChampionRoleData } from "../models/dataset/ChampionRoleData";
import { Role, ROLES } from "../models/Role";
import { ratingToWinrate } from "../rating/ratings";

const KEY = "1";

function createDataset(
    winrate: number,
    games: number,
    changedThisPatch?: boolean,
): Dataset {
    const statsByRole = {} as ChampionData["statsByRole"];
    for (const role of ROLES) {
        const roleData = defaultChampionRoleData();
        roleData.games = games;
        roleData.wins = Math.round(games * winrate);
        statsByRole[role] = roleData;
    }

    const championData: Record<string, ChampionData> = {
        [KEY]: {
            id: "Champion",
            key: KEY,
            name: "Champion",
            i18n: {},
            statsByRole,
            attributes:
                changedThisPatch === undefined
                    ? undefined
                    : { tags: [], attackRange: 175, changedThisPatch },
        },
    };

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

// A champion buffed this patch: strong now, weak over the last 30 days
const CURRENT_WINRATE = 0.6;
const HISTORICAL_WINRATE = 0.4;
const PRIOR = 1000;

const ratingFor = (changedThisPatch?: boolean) =>
    analyzeChampion(
        createDataset(CURRENT_WINRATE, 2000, changedThisPatch),
        createDataset(HISTORICAL_WINRATE, 50000),
        Role.Top,
        KEY,
        PRIOR,
    ).rating;

describe("patch recency", () => {
    it("leans on the current patch for a champion that just changed", () => {
        // The 30-day window describes the champion before the change, so it
        // should pull the estimate down less
        expect(ratingFor(true)).toBeGreaterThan(ratingFor(false));
    });

    it("leaves an untouched champion exactly as before", () => {
        expect(ratingFor(false)).toBeCloseTo(ratingFor(undefined), 9);
    });

    it("keeps the estimate between the two windows either way", () => {
        for (const changed of [true, false]) {
            const winrate = ratingToWinrate(ratingFor(changed));
            expect(winrate).toBeGreaterThan(HISTORICAL_WINRATE);
            expect(winrate).toBeLessThan(CURRENT_WINRATE);
        }
    });

    it("widens the uncertainty, since less prior is anchoring it", () => {
        const errorFor = (changedThisPatch: boolean) =>
            analyzeChampion(
                createDataset(CURRENT_WINRATE, 2000, changedThisPatch),
                createDataset(HISTORICAL_WINRATE, 50000),
                Role.Top,
                KEY,
                PRIOR,
            ).ratingStdError;

        expect(errorFor(true)).toBeGreaterThan(errorFor(false));
    });
});
