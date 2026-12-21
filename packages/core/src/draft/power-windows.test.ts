import { describe, expect, it } from "bun:test";
import { Role } from "../models/Role";
import { Dataset } from "../models/dataset/Dataset";
import { ChampionData } from "../models/dataset/ChampionData";
import { defaultChampionRoleData } from "../models/dataset/ChampionRoleData";
import { AnalyzeDraftConfig } from "./analysis";
import { analyzeDraftExtra } from "./extra-analysis";
import { powerWindowsOf, WINDOW_SPREAD, WINDOW_Z } from "./power-windows";

/** Winrate by game length, the same games in each. */
type Curve = { games: number; winrates: number[] };

function dataset(champions: Record<string, [Role, Curve]>): Dataset {
    const championData: Record<string, ChampionData> = {};
    for (const [key, [role, curve]] of Object.entries(champions)) {
        const statsByRole = Object.fromEntries(
            [0, 1, 2, 3, 4].map((r) => [r, defaultChampionRoleData()]),
        ) as ChampionData["statsByRole"];
        const line = statsByRole[role];
        curve.winrates.forEach((w, i) => {
            line.statsByTime[i] = { games: curve.games, wins: curve.games * w };
        });
        line.games = curve.games * curve.winrates.length;
        line.wins = line.statsByTime.reduce((s, b) => s + b.wins, 0);
        championData[key] = {
            id: `C${key}`,
            key,
            name: `C${key}`,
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

const config = {
    ignoreChampionWinrates: false,
    riskLevel: "medium",
    minGames: 1000,
} as AnalyzeDraftConfig;

function windows(
    ds: Dataset,
    team: Map<Role, string>,
    enemy: Map<Role, string>,
) {
    return powerWindowsOf(
        ds,
        team,
        enemy,
        config,
        analyzeDraftExtra(ds, ds, team, enemy, config),
        analyzeDraftExtra(ds, ds, enemy, team, config),
    );
}

const FLAT = [0.5, 0.5, 0.5, 0.5, 0.5];
const EARLY = [0.6, 0.56, 0.5, 0.45, 0.4];

describe("powerWindowsOf", () => {
    it("needs a champion on each side", () => {
        const ds = dataset({
            "1": [Role.Bottom, { games: 1e5, winrates: FLAT }],
        });
        expect(
            windows(ds, new Map([[Role.Bottom, "1"]]), new Map()),
        ).toBeUndefined();
    });

    it("gives no advice on flat curves", () => {
        const ds = dataset({
            "1": [Role.Bottom, { games: 1e5, winrates: FLAT }],
            "2": [Role.Bottom, { games: 1e5, winrates: FLAT }],
        });
        const w = windows(
            ds,
            new Map([[Role.Bottom, "1"]]),
            new Map([[Role.Bottom, "2"]]),
        )!;
        expect(w.spread).toBeCloseTo(0, 5);
        expect(w.advice).toBeUndefined();
    });

    it("tells an early draft to push before its lead fades", () => {
        const ds = dataset({
            "1": [Role.Bottom, { games: 1e5, winrates: EARLY }],
            "2": [Role.Bottom, { games: 1e5, winrates: FLAT }],
        });
        const w = windows(
            ds,
            new Map([[Role.Bottom, "1"]]),
            new Map([[Role.Bottom, "2"]]),
        )!;
        expect(w.best).toBe(0);
        expect(w.worst).toBe(4);
        expect(w.spread).toBeGreaterThan(WINDOW_SPREAD);
        expect(w.z).toBeGreaterThan(WINDOW_Z);
        // Midway between +10 and −10 is 0, reached at 25-30.
        expect(w.advice).toEqual({ shape: "early", minute: 25, strong: false });
    });

    it("mirrors into a late draft that holds until it turns", () => {
        const ds = dataset({
            "1": [Role.Bottom, { games: 1e5, winrates: FLAT }],
            "2": [Role.Bottom, { games: 1e5, winrates: EARLY }],
        });
        const w = windows(
            ds,
            new Map([[Role.Bottom, "1"]]),
            new Map([[Role.Bottom, "2"]]),
        )!;
        expect(w.advice).toEqual({ shape: "late", minute: 25, strong: false });
    });

    it("stays silent when the curve is too thin to trust", () => {
        const ds = dataset({
            "1": [Role.Bottom, { games: 200, winrates: EARLY }],
            "2": [Role.Bottom, { games: 200, winrates: FLAT }],
        });
        const w = windows(
            ds,
            new Map([[Role.Bottom, "1"]]),
            new Map([[Role.Bottom, "2"]]),
        )!;
        // The prior pulls the 20-point curve to a sixth of it.
        expect(w.advice).toBeUndefined();
        expect(w.spread).toBeLessThan(5);
    });
});
