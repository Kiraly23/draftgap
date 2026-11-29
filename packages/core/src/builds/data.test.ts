import { describe, expect, it } from "bun:test";
import { QueryClient } from "@tanstack/query-core";
import type { QwikLolalyticsData } from "../../../../apps/dataset/src/lolalytics/qwik";
import { Role } from "../models/Role";
import { Dataset } from "../models/dataset/Dataset";
import { AnalyzeDraftConfig } from "../draft/analysis";
import { analyzeBuild } from "./analysis";
import {
    LolalyticsBuildRequest,
    fetchBuildData,
    lolalyticsBuildPath,
    lolalyticsChampionId,
} from "./data";

const dataset = {
    version: "16.23.1",
    championData: {
        "145": { id: "Kaisa" },
        "51": { id: "Caitlyn" },
        "111": { id: "Nautilus" },
        "62": { id: "MonkeyKing" },
    },
    runeData: {
        8008: { id: 8008, slot: 0 },
        9111: { id: 9111, slot: 1 },
    },
    statShardData: {
        5005: { id: 5005, positions: [{ slot: 0, index: 1 }] },
        5008: {
            id: 5008,
            positions: [
                { slot: 0, index: 0 },
                { slot: 1, index: 0 },
            ],
        },
        5011: { id: 5011, positions: [{ slot: 2, index: 0 }] },
    },
} as unknown as Dataset;

/** A build page in the shape lolalytics serves it in November 2026. */
function page(
    games: number,
    winrate: number,
    item1 = 6672,
): QwikLolalyticsData {
    return {
        header: { n: games, wr: winrate },
        skill6: [],
        runes: {
            stats: {
                // [pickrate, winrate, games], primary then secondary
                "8008": [[95, 52, games * 0.95]],
                "9111": [
                    [60, 51, games * 0.6],
                    [10, 49, games * 0.1],
                ],
                // Listed but never taken
                "8010": [[0, 0, 0]],
                "5005": [[98, 51.5, games * 0.98]],
                "5008f": [[99, 51.5, games * 0.99]],
                "5011": [[30, 52, games * 0.3]],
            },
        },
        // [id, winrate, pickrate, games, time]
        boots: [
            [3006, 51.6, 80, games * 0.8, 14],
            [1001, 35, 2, games * 0.02, 9],
        ],
        item1: [[item1, 51.4, 79, games * 0.79, 11]],
        item2: [],
        item3: [],
        item4: [],
        item5: [],
        // [set, winrate, pickrate, games]
        startSet: [["2003_1055_2003", 51.5, 88, games * 0.88]],
        spells: [["4_21", 51.6, 68, games * 0.68]],
        skillOrder: [["QEW", 52.4, 86, games * 0.86]],
        // Per level, [winrate, pickrate, games] for Q, W, E, R
        skillEarly: [
            [
                [51.5, 98, games * 0.98],
                [51.7, 2, games * 0.02],
                [48.9, 0, 0],
                [0, 0, 0],
            ],
        ],
    } as unknown as QwikLolalyticsData;
}

describe("lolalyticsBuildPath", () => {
    it("builds the page of a champion in a lane", () => {
        expect(
            lolalyticsBuildPath({
                champion: "kaisa",
                lane: "bottom",
                tier: "emerald_plus",
                patch: "16.23",
            }),
        ).toBe("/lol/kaisa/build/?lane=bottom&tier=emerald_plus&patch=16.23");
    });

    it("builds a matchup page without a region, which would make it 404", () => {
        const path = lolalyticsBuildPath({
            champion: "kaisa",
            lane: "bottom",
            tier: "emerald_plus",
            patch: "30",
            vs: "caitlyn",
            vsLane: "bottom",
        });
        expect(path).toBe(
            "/lol/kaisa/vs/caitlyn/build/?lane=bottom&tier=emerald_plus&patch=30&vslane=bottom",
        );
        expect(path).not.toContain("region");
    });
});

describe("lolalyticsChampionId", () => {
    it("lowercases the Riot id and renames Wukong", () => {
        expect(lolalyticsChampionId(dataset, "145")).toBe("kaisa");
        expect(lolalyticsChampionId(dataset, "62")).toBe("wukong");
        expect(lolalyticsChampionId(dataset, "999")).toBeUndefined();
    });
});

describe("fetchBuildData", () => {
    const opponents = new Map([
        [Role.Bottom, "51"],
        [Role.Support, "111"],
    ]);

    async function fetchWith(
        pages: (
            request: LolalyticsBuildRequest,
        ) => QwikLolalyticsData | undefined,
    ) {
        const requests: LolalyticsBuildRequest[] = [];
        const result = await fetchBuildData(
            new QueryClient(),
            async (request) => {
                requests.push(request);
                return pages(request);
            },
            dataset,
            "emerald_plus",
            "145",
            Role.Bottom,
            opponents,
        );
        return { result, requests };
    }

    it("asks for the patch, the 30 days and each opponent, in the bracket in use", async () => {
        const { requests } = await fetchWith(() => page(1000, 51));

        expect(requests).toHaveLength(4);
        expect(requests.every((r) => r.tier === "emerald_plus")).toBe(true);
        expect(requests.map((r) => r.patch).sort()).toEqual([
            "16.23",
            "30",
            "30",
            "30",
        ]);
        expect(
            requests.filter((r) => r.vs).map((r) => [r.vs, r.vsLane]),
        ).toEqual([
            ["caitlyn", "bottom"],
            ["nautilus", "support"],
        ]);
    });

    it("reads the stats in the order lolalytics serves them", async () => {
        const {
            result: [patch],
        } = await fetchWith(() => page(1000, 51));

        expect(patch.games).toBe(1000);
        expect(patch.wins).toBe(510);
        expect(patch.runes.primary["8008"]).toEqual({ wins: 494, games: 950 });
        expect(patch.runes.secondary["9111"]).toEqual({ wins: 49, games: 100 });
        // A rune nobody took is left out rather than read as 0/0
        expect(patch.runes.primary["8010"]).toBeUndefined();
        expect(patch.runes.shards.offense["5005"].games).toBe(980);
        expect(patch.runes.shards.flex["5008"].games).toBe(990);
        expect(patch.runes.shards.defense["5011"].games).toBe(300);
        // Base boots are not a choice
        expect(Object.keys(patch.items.boots)).toEqual(["3006"]);
        expect(patch.items.statsByOrder[0]["6672"].games).toBe(790);
        expect(patch.items.startingSets["1055_2003_2003"].games).toBe(880);
        expect(patch.summonerSpells["21_4"].games).toBe(680);
        expect(patch.skills.order.QEW).toEqual({ wins: 451, games: 860 });
        expect(patch.skills.level[0].Q).toEqual({ wins: 505, games: 980 });
        expect(patch.skills.level[0].E.games).toBe(0);
    });

    it("drops a matchup lolalytics has no page for, keeps the others", async () => {
        const {
            result: [, full],
        } = await fetchWith((r) =>
            r.vs === "nautilus" ? undefined : page(1000, 51),
        );

        expect(full.matchups.map((m) => m.championKey)).toEqual(["51"]);
    });

    it("drops a matchup page served without its stats", async () => {
        const {
            result: [, full],
        } = await fetchWith((r) =>
            r.vs === "caitlyn"
                ? ({ header: { n: 0, wr: 0 } } as unknown as QwikLolalyticsData)
                : page(1000, 51),
        );

        expect(full.matchups.map((m) => m.championKey)).toEqual(["111"]);
    });

    it("fails when the champion's own page is missing", async () => {
        await expect(
            fetchWith((r) => (r.vs ? page(1000, 51) : undefined)),
        ).rejects.toThrow();
    });

    it("analyses an item taken this patch that a matchup never saw", async () => {
        // The patch has a new first item; the 30 days and the matchups only
        // know the old one
        const {
            result: [patch, full],
        } = await fetchWith((r) =>
            r.patch === "16.23" ? page(1000, 51, 3087) : page(5000, 51),
        );

        const result = analyzeBuild(dataset, dataset, patch, full, {
            riskLevel: "medium",
        } as AnalyzeDraftConfig);
        const newItem = result.items.statsByOrder[0]["3087"];
        expect(Number.isFinite(newItem.totalRating)).toBe(true);
        expect(
            newItem.matchupResult.matchupResults.every((m) =>
                Number.isFinite(m.rating),
            ),
        ).toBe(true);
    });
});
