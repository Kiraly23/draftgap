import { describe, expect, it } from "bun:test";
import { Role } from "../models/Role";
import { Dataset } from "../models/dataset/Dataset";
import { ChampionData } from "../models/dataset/ChampionData";
import { defaultChampionRoleData } from "../models/dataset/ChampionRoleData";
import { ratingToWinrate } from "../rating/ratings";
import { AnalyzeDraftConfig } from "./analysis";
import { mainChampion } from "./main-champion";

type Line = { role: Role; games: number; winrate: number };

/** Champions played in the roles given only, with no pairs unless set. */
function dataset(champions: Record<string, Line[]>): Dataset {
    const championData: Record<string, ChampionData> = {};
    for (const [key, lines] of Object.entries(champions)) {
        const statsByRole = Object.fromEntries(
            [0, 1, 2, 3, 4].map((role) => [role, defaultChampionRoleData()]),
        ) as ChampionData["statsByRole"];
        for (const line of lines) {
            statsByRole[line.role].games = line.games;
            statsByRole[line.role].wins = line.games * line.winrate;
        }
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

/** Sets how `a` does against `b`, or with `b`, both ways round. */
function pair(
    data: Dataset,
    kind: "matchup" | "synergy",
    a: [Role, string],
    b: [Role, string],
    games: number,
    winrate: number,
) {
    const [roleA, keyA] = a;
    const [roleB, keyB] = b;
    const other = kind === "matchup" ? 1 - winrate : winrate;
    data.championData[keyA].statsByRole[roleA][kind][roleB][keyB] = {
        championKey: keyB,
        games,
        wins: games * winrate,
    };
    data.championData[keyB].statsByRole[roleB][kind][roleA][keyA] = {
        championKey: keyA,
        games,
        wins: games * other,
    };
}

const config: AnalyzeDraftConfig = {
    ignoreChampionWinrates: false,
    riskLevel: "medium",
    minGames: 0,
};

const line = (role: Role, winrate = 0.5, games = 40000): Line[] => [
    { role, games, winrate },
];

/** Four marksmen, two supports, two junglers, all even unless set. */
function lanes(strong = 0.5) {
    return dataset({
        "1": line(Role.Bottom, strong),
        "2": line(Role.Bottom),
        "3": line(Role.Bottom),
        "4": line(Role.Bottom),
        "10": line(Role.Support),
        "11": line(Role.Support),
        "20": line(Role.Jungle),
        "21": line(Role.Jungle),
    });
}

const byKey = (ranking: ReturnType<typeof mainChampion>, key: string) =>
    ranking.champions.find((c) => c.championKey === key)!;

describe("mainChampion", () => {
    it("ranks the strongest first and calls the even ones a tie", () => {
        const strong = mainChampion(lanes(0.53), lanes(0.53), config);
        expect(strong.champions[0].championKey).toBe("1");
        expect(strong.tiedAtTop).toBe(1);
        expect(strong.champions[0].season.winrate).toBeGreaterThan(0.52);

        const even = mainChampion(lanes(), lanes(), config);
        expect(even.tiedAtTop).toBe(4);
        for (const c of even.champions) {
            expect(c.season.winrate).toBeCloseTo(0.5, 6);
        }
    });

    it("prices a hard counter in blind, apart from the season", () => {
        const data = lanes();
        pair(
            data,
            "matchup",
            [Role.Bottom, "2"],
            [Role.Bottom, "3"],
            20000,
            0.4,
        );
        const ranking = mainChampion(data, data, config);
        const countered = byKey(ranking, "2");
        expect(countered.blind.counters[0].championKey).toBe("3");
        expect(countered.blind.ratingStdError).toBeGreaterThan(0);
        expect(countered.blind.rating).toBeGreaterThan(
            byKey(ranking, "4").blind.rating,
        );

        // Only the counter-pick chance makes it cost anything, and the data
        // hold none by default
        expect(ranking.counterChance).toBe(0);
        const never = mainChampion(data, data, config, { counterChance: 0 });
        expect(countered.season.rating).toBeCloseTo(
            byKey(never, "2").season.rating,
            6,
        );
        const always = mainChampion(data, data, config, { counterChance: 1 });
        expect(byKey(always, "2").season.rating).toBeCloseTo(
            byKey(never, "2").season.rating - countered.blind.rating,
            6,
        );
    });

    it("counts a support synergy only as far as the winrate lacks it", () => {
        // Always played with its best support: a random one does worse.
        const lucky = lanes();
        pair(
            lucky,
            "synergy",
            [Role.Bottom, "1"],
            [Role.Support, "10"],
            20000,
            0.6,
        );
        const alone = byKey(mainChampion(lucky, lucky, config), "1");
        expect(alone.support.rating).toBeLessThan(0);
        expect(alone.support.spread).toBeGreaterThan(0);

        // Played with both as often as they are picked: nothing to correct.
        const fair = lanes();
        pair(
            fair,
            "synergy",
            [Role.Bottom, "1"],
            [Role.Support, "10"],
            20000,
            0.6,
        );
        pair(
            fair,
            "synergy",
            [Role.Bottom, "1"],
            [Role.Support, "11"],
            20000,
            0.5,
        );
        expect(
            byKey(mainChampion(fair, fair, config), "1").support.rating,
        ).toBeCloseTo(0, 6);
    });

    it("counts the supports' own strength the winrate lacks", () => {
        // Always played with the weaker support: a random one is stronger
        const data = dataset({
            "1": line(Role.Bottom),
            "2": line(Role.Bottom),
            "10": line(Role.Support, 0.54),
            "11": line(Role.Support, 0.5),
        });
        pair(
            data,
            "synergy",
            [Role.Bottom, "1"],
            [Role.Support, "11"],
            20000,
            0.5,
        );
        pair(
            data,
            "synergy",
            [Role.Bottom, "2"],
            [Role.Support, "10"],
            10000,
            0.54,
        );
        pair(
            data,
            "synergy",
            [Role.Bottom, "2"],
            [Role.Support, "11"],
            10000,
            0.5,
        );
        const ranking = mainChampion(data, data, config);
        const unlucky = byKey(ranking, "1");
        expect(unlucky.support.strength).toBeGreaterThan(0);
        expect(unlucky.support.rating).toBeGreaterThan(0);
        // Played with both as often as drawn: nothing to correct
        expect(byKey(ranking, "2").support.strength).toBeCloseTo(0, 6);
        expect(ranking.champions[0].championKey).toBe("1");
    });

    it("draws the jungler from his pool", () => {
        const data = lanes();
        pair(
            data,
            "synergy",
            [Role.Bottom, "4"],
            [Role.Jungle, "20"],
            20000,
            0.6,
        );
        pair(
            data,
            "synergy",
            [Role.Bottom, "4"],
            [Role.Jungle, "21"],
            20000,
            0.5,
        );
        const anyone = byKey(mainChampion(data, data, config), "4");
        expect(anyone.jungle.rating).toBeCloseTo(0, 6);

        const pooled = byKey(
            mainChampion(data, data, config, {
                partnerPool: [{ championKey: "20", weight: 3 }],
            }),
            "4",
        );
        expect(pooled.jungle.rating).toBeGreaterThan(0);
        expect(pooled.jungle.partners.map((p) => p.championKey)).toEqual([
            "20",
        ]);
        expect(pooled.season.winrate).toBeGreaterThan(anyone.season.winrate);
    });

    it("draws the same season from the same seed", () => {
        const data = lanes(0.52);
        pair(
            data,
            "synergy",
            [Role.Bottom, "1"],
            [Role.Support, "10"],
            20000,
            0.6,
        );
        const a = mainChampion(data, data, config, { seed: 3 });
        const b = mainChampion(data, data, config, { seed: 3 });
        expect(a.champions[0].season).toEqual(b.champions[0].season);
        const s = a.champions[0].season;
        expect(s.low).toBeLessThan(s.winrate);
        expect(s.high).toBeGreaterThan(s.winrate);
        expect(s.draftLow).toBeLessThanOrEqual(s.draftHigh);
        // The drafts only add the bend of the curve to the summed rating
        expect(s.winrate).toBeCloseTo(ratingToWinrate(s.rating), 2);
    });

    it("keeps only a class when asked", () => {
        const data = lanes(0.53);
        data.championData["2"].attributes = {
            tags: ["Marksman"],
            attackRange: 550,
        };
        const ranking = mainChampion(data, data, config, { tag: "Marksman" });
        expect(ranking.champions.map((c) => c.championKey)).toEqual(["2"]);
        expect(ranking.hasClasses).toBe(true);

        // No classes in the dataset: the filter is dropped, and said so
        const bare = mainChampion(lanes(), lanes(), config, {
            tag: "Marksman",
        });
        expect(bare.hasClasses).toBe(false);
        expect(bare.champions).toHaveLength(4);
        expect(
            mainChampion(data, data, config, { tag: "Tank" }).champions,
        ).toEqual([]);
    });

    it("reads the scaling from the game lengths", () => {
        const data = lanes();
        const times = data.championData["1"].statsByRole[Role.Bottom];
        times.statsByTime = [
            { games: 1000, wins: 450 },
            { games: 1000, wins: 480 },
            { games: 1000, wins: 500 },
            { games: 1000, wins: 520 },
            { games: 1000, wins: 560 },
        ];
        const scaling = byKey(mainChampion(data, data, config), "1").scaling;
        expect(scaling.shift).toBeCloseTo(0.11, 6);
        expect(scaling.buckets).toHaveLength(5);
    });
});
