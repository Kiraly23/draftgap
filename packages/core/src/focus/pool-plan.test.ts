import { describe, expect, it } from "bun:test";
import { ChampionData } from "../models/dataset/ChampionData";
import { defaultChampionRoleData } from "../models/dataset/ChampionRoleData";
import { Dataset } from "../models/dataset/Dataset";
import { Role } from "../models/Role";
import { PoolData } from "../duo/duo";
import { knownChampions, planPool } from "./pool-plan";

/** Champions by role, each with 100,000 games there. */
function dataset(champions: Record<string, [Role, number][]>): Dataset {
    const championData = Object.fromEntries(
        Object.entries(champions).map(([key, lines]) => {
            const statsByRole = Object.fromEntries(
                [0, 1, 2, 3, 4].map((role) => [role, defaultChampionRoleData()]),
            ) as ChampionData["statsByRole"];
            for (const [role, winrate] of lines) {
                statsByRole[role].games = 100_000;
                statsByRole[role].wins = 100_000 * winrate;
            }
            return [
                key,
                { id: `C${key}`, key, name: `C${key}`, i18n: {}, statsByRole },
            ];
        }),
    );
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

/** Junglers alike but "5", 3 points better, and the enemies "10" and "11". */
function jungle(): PoolData {
    const champions: Record<string, [Role, number][]> = {
        "1": [[1, 0.5]],
        "2": [[1, 0.5]],
        "3": [[1, 0.5]],
        "5": [[1, 0.53]],
        "10": [[1, 0.5]],
        "11": [[1, 0.5]],
    };
    return {
        month: dataset(champions),
        patch: dataset(champions),
        priors: {
            champion: 1000,
            duo: 1000,
            laneMatchup: 1000,
            crossMatchup: 1000,
        },
    };
}

function matchup(d: PoolData, ally: string, enemy: string, winrate: number) {
    const set = (a: string, b: string, w: number) => {
        d.month.championData[a].statsByRole[1].matchup[1][b] = {
            championKey: b,
            games: 100_000,
            wins: 100_000 * w,
        };
    };
    set(ally, enemy, winrate);
    set(enemy, ally, 1 - winrate);
}

const keys = (plan: ReturnType<typeof planPool>) =>
    plan!.picks.map((p) => p.championKey).sort();
const games = (n: number) => ({ games: n, points: 0 });

describe("planPool", () => {
    it("prefers the champions you play most among equals", () => {
        const plan = planPool(jungle(), Role.Jungle, {
            size: 2,
            exclude: ["5"],
            known: { "2": games(8), "3": games(20), "1": games(4) },
        });
        expect(keys(plan)).toEqual(["2", "3"]);
        expect(plan!.picks.every((p) => p.reason === "started")).toBe(true);
        expect(plan!.current!.gain).toBeCloseTo(0, 10);
    });

    it("proposes a new champion only for a gain that shows", () => {
        const plan = planPool(jungle(), Role.Jungle, {
            size: 2,
            known: { "1": games(20), "2": games(8) },
        });
        expect(keys(plan)).toEqual(["1", "5"]);
        const added = plan!.picks.find((p) => p.championKey === "5")!;
        expect(added.reason).toBe("learn");
        expect(plan!.current!.significant).toBe(true);
        expect(plan!.current!.noticeable).toBe(true);
    });

    it("does not add a champion that only repeats the pool's answers", () => {
        // "1" and "2" beat "10" alike; "3" beats "11", which they lose to
        const d = jungle();
        for (const key of ["1", "2"]) {
            matchup(d, key, "10", 0.56);
            matchup(d, key, "11", 0.44);
        }
        matchup(d, "3", "10", 0.44);
        matchup(d, "3", "11", 0.56);
        const plan = planPool(d, Role.Jungle, {
            size: 2,
            exclude: ["5", "10", "11"],
            known: { "1": games(20), "2": games(18), "3": games(4) },
        });
        expect(keys(plan)).toEqual(["1", "3"]);
    });

    it("keeps and leaves out what you say, even your best pick", () => {
        const plan = planPool(jungle(), Role.Jungle, {
            size: 2,
            keep: ["3", "3", "404"],
            exclude: ["5", "1"],
            known: { "1": games(50), "2": games(5) },
        });
        expect(keys(plan)).toEqual(["2", "3"]);
        expect(plan!.picks.find((p) => p.championKey === "3")!.reason).toBe(
            "kept",
        );
    });

    it("names the champion to play when one is banned, and what it costs", () => {
        const plan = planPool(jungle(), Role.Jungle, {
            size: 2,
            known: { "1": games(20) },
        });
        const best = plan!.picks.find((p) => p.championKey === "5")!;
        expect(best.ifBanned!.championKey).toBe("1");
        expect(best.ifBanned!.loss).toBeGreaterThan(0.02);
        const alone = planPool(jungle(), Role.Jungle, { size: 1 });
        expect(alone!.picks[0].ifBanned).toBeUndefined();
    });

    it("counts mastery points only in the champion's main role", () => {
        const d = jungle();
        for (const data of [d.month, d.patch]) {
            const mid = data.championData["2"].statsByRole[2];
            mid.games = 400_000;
            mid.wins = 200_000;
        }
        const plan = planPool(d, Role.Jungle, {
            size: 1,
            exclude: ["5"],
            known: {
                "2": { games: 0, points: 90_000 },
                "3": { games: 0, points: 5_000 },
            },
        });
        expect(keys(plan)).toEqual(["3"]);
        expect(plan!.current!.pool).toEqual(["3"]);
    });

    it("works without any history, and says so by having no current pool", () => {
        const plan = planPool(jungle(), Role.Jungle, { size: 3 });
        expect(plan!.picks).toHaveLength(3);
        expect(plan!.current).toBeUndefined();
        const usage = plan!.picks.reduce((s, p) => s + p.usage, 0);
        // Half the six junglers faced are one of the three: two answers left
        expect(usage).toBeCloseTo((1 - 0.2 ** 3 + 1 - 0.2 ** 2) / 2, 10);
    });

    it("gives nothing for a role without data, a short pool when few are left", () => {
        expect(planPool(jungle(), Role.Top, { size: 3 })).toBeUndefined();
        const plan = planPool(jungle(), Role.Jungle, {
            size: 5,
            exclude: ["2", "3", "5", "10", "11"],
        });
        expect(keys(plan)).toEqual(["1"]);
    });
});

describe("knownChampions", () => {
    it("counts a game once and takes the larger record", () => {
        const game = (gameId: number, championKey: string) => ({
            gameId,
            championKey,
        });
        expect(
            knownChampions(
                [game(1, "a"), game(1, "a"), game(2, "a"), game(3, "b")],
                { a: { games: 1 }, b: { games: 7 } },
                { b: 500, c: 9_000 },
            ),
        ).toEqual({
            a: { games: 2, points: 0 },
            b: { games: 7, points: 500 },
            c: { games: 0, points: 9_000 },
        });
    });
});
