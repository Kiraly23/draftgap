import { describe, expect, it } from "bun:test";
import { toDatedDraft } from "./riot";
import { readArchived, sampleFromArchive, recordedSamples, type Archive } from "./samples";
import { verdictText } from "./report";
import { MODEL_VERSION } from "@draftgap/core/src/draft/calibration";
import { defaultChampionRoleData } from "@draftgap/core/src/models/dataset/ChampionRoleData";
import { DEFAULT_TERM_WEIGHTS } from "@draftgap/core/src/draft/analysis";
import { predict } from "@draftgap/core/src/backtest/temporal";
import type { Dataset } from "@draftgap/core/src/models/dataset/Dataset";

const t = Date.UTC(2026, 11, 20);
const cohort = { bracket: "emerald_plus", risk: "medium" } as const;
const info = {
    gameVersion: "16.24.456.123", gameStartTimestamp: t, queueId: 420, gameDuration: 1500,
    participants: Array.from({ length: 10 }, (_, i) => ({
        teamPosition: ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"][i % 5],
        championId: i + 1, teamId: i < 5 ? 100 : 200, win: i < 5,
    })),
};

function archive(): Archive {
    const championData: Dataset["championData"] = {};
    for (let i = 1; i <= 10; i++) {
        const key = String(i);
        const statsByRole = Object.fromEntries(
            [0, 1, 2, 3, 4].map((r) => [r, {
                ...defaultChampionRoleData(), wins: 5000, games: 10000,
            }]),
        ) as Dataset["championData"][string]["statsByRole"];
        championData[key] = { key, id: key, name: key, i18n: {}, statsByRole };
    }
    championData["1"].statsByRole[0].matchup[0]["6"] =
        { championKey: "6", games: 1000, wins: 550 };
    championData["6"].statsByRole[0].matchup[0]["1"] =
        { championKey: "1", games: 1000, wins: 450 };
    const patch = {
        version: "16.24.1", date: new Date(t - 1000).toISOString(), championData,
    } as Dataset;
    return {
        capturedAt: t - 500, bracket: cohort.bracket, patch,
        full: { ...patch, version: "30", priorGames: { laneMatchup: 2000 } },
    };
}

describe("dated samples", () => {
    it("keeps dates, side and patch and rejects remakes or missing outcomes", () => {
        const draft = toDatedDraft("g", { info })!;
        expect(draft.startedAt).toBe(t);
        expect(draft.gameVersion).toBe(info.gameVersion);
        expect(draft.allyWon).toBe(true);
        expect(toDatedDraft("g", { info: { ...info, gameDuration: 120 } })).toBeUndefined();
        const players = info.participants.map((p) => ({ ...p, win: undefined }));
        expect(toDatedDraft("g", { info: { ...info, participants: players } })).toBeUndefined();
        const early = info.participants.map((p) => ({ ...p, gameEndedInEarlySurrender: true }));
        expect(toDatedDraft("g", { info: { ...info, participants: early } })).toBeUndefined();
    });

    it("uses the supplied prior and rejects later data and mismatched patches", () => {
        const draft = toDatedDraft("g", { info })!;
        const src = archive();
        const row = sampleFromArchive(draft, src, cohort)!;
        expect(predict(row.terms, DEFAULT_TERM_WEIGHTS)).toBeCloseTo(0.5 + 0.05 / 3, 9);
        expect(sampleFromArchive(draft, { ...src, capturedAt: t }, cohort)).toBeUndefined();
        expect(sampleFromArchive({ ...draft, gameVersion: "16.25.0" }, src, cohort)).toBeUndefined();
        src.full.date = new Date(t + 1000).toISOString();
        expect(sampleFromArchive(draft, src, cohort)).toBeUndefined();
    });

    function frozenRecord() {
        const date = new Date(t - 50).toISOString();
        const model = {
            version: MODEL_VERSION, bracket: cohort.bracket, patch: "16.24.1",
            patchDataAt: date, fullDataAt: date, weights: DEFAULT_TERM_WEIGHTS,
            terms: { champion: 0, duo: 0, matchup: 0 },
        };
        return {
            model, gameId: 1, recordedAt: t, winrate: 0.5, winrateStdError: 0.01,
            ally: [], enemy: [], queueId: 420, riskLevel: "medium", win: true,
        };
    }

    it("verifies the frozen terms, cohort and dates before fitting", () => {
        const r = frozenRecord();
        const input = [r, { ...r, recordedAt: t - 100 }, { ...r, queueId: 440 }, { ...r, model: undefined }];
        const { samples, replayMismatches } = recordedSamples(input, cohort);
        expect(samples).toHaveLength(1);
        expect(replayMismatches).toBe(0);
    });

    it("counts failed replays without dropping the surrounding valid matches", () => {
        const r = frozenRecord();
        const { model } = r;
        const result = recordedSamples([
            r,
            { ...r, gameId: 2, winrate: 0.7 },
            { ...r, gameId: 3, model: { ...model, terms: { ...model.terms, duo: null } } },
            { ...r, gameId: 4, winrate: 0.7, queueId: 440 },
            { ...r, gameId: 5, winrate: 0.5 + 1e-10 },
        ], cohort);
        expect(result.samples.map((s) => s.id)).toEqual(["1", "5"]);
        expect(result.replayMismatches).toBe(2);
    });
});

describe("exclusions", () => {
    it("gives each excluded record one reason, and the counts add up", () => {
        const date = new Date(t - 50).toISOString();
        const model = {
            version: MODEL_VERSION, bracket: cohort.bracket, patch: "16.24.1",
            patchDataAt: date, fullDataAt: date, weights: DEFAULT_TERM_WEIGHTS,
            terms: { champion: 0, duo: 0, matchup: 0 },
        };
        const r = {
            model, gameId: 1, recordedAt: t, winrate: 0.5, winrateStdError: 0.01,
            ally: [], enemy: [], queueId: 420, riskLevel: "medium", win: true,
        };
        const input = [
            r,
            "garbage",
            { ...r, gameId: 2, void: "remake" },
            // A remake on another queue is told as a remake, the first check
            { ...r, gameId: 3, void: "remake", queueId: 440 },
            { ...r, gameId: 4, win: undefined },
            { ...r, gameId: 5, queueId: 440 },
            { ...r, gameId: 6, model: { ...model, bracket: "gold" } },
            { ...r, gameId: 7, recordedAt: t - 100 },
            { ...r, gameId: 8, winrate: 0.7 },
        ];
        const { samples, excluded } = recordedSamples(input, cohort);
        expect(excluded).toEqual({
            "not-a-game": 1,
            remake: 2,
            "no-outcome": 1,
            "other-queue": 1,
            "other-elo": 1,
            "data-after-game": 1,
            "replay-mismatch": 1,
        });
        const total = Object.values(excluded).reduce((a, b) => a + b, 0);
        expect(samples.length + total).toBe(input.length);
    });

    it("names why an archived game cannot be scored", () => {
        const draft = toDatedDraft("g", { info })!;
        const src = archive();
        expect(typeof readArchived(draft, src, cohort)).toBe("object");
        expect(readArchived(draft, { ...src, capturedAt: t }, cohort)).toBe("no-earlier-capture");
        expect(readArchived({ ...draft, gameVersion: "16.25.0" }, src, cohort)).toBe("other-patch");
        expect(readArchived({ ...draft, duration: 200 }, src, cohort)).toBe("too-short");
        const team = { ...draft.allyTeam, 0: "999" };
        expect(readArchived({ ...draft, allyTeam: team }, src, cohort)).toBe("unknown-champion");
    });
});

describe("verdict", () => {
    const v = { selected: "ridge", testGames: 120, testDays: 12 };
    it("says what the test period supports, with how much it rests on", () => {
        expect(verdictText({ ...v, result: "better" })).toBe(
            "Test : 120 parties sur 12 jours. ridge fait mieux que les poids fixes, intervalle à 95 % entièrement sous zéro.",
        );
        expect(verdictText({ ...v, result: "no-difference" })).toContain("contient zéro");
        expect(verdictText({ ...v, testDays: 4, result: "too-few-days" })).toContain(
            "Moins de 10 jours de test",
        );
    });
});
