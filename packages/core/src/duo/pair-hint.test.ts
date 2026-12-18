import { describe, expect, it } from "bun:test";
import { Dataset } from "../models/dataset/Dataset";
import { ChampionData } from "../models/dataset/ChampionData";
import { defaultChampionRoleData } from "../models/dataset/ChampionRoleData";
import { Role } from "../models/Role";
import { DuoGame, PoolData } from "./duo";
import { duoRolePool, pairHint, pairHintSigmas } from "./pair-hint";

type Line = { role: Role; games: number; winrate: number };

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

/** Sets how a bottom and a jungle champion did together, both ways round. */
function together(
    data: Dataset,
    bottom: string,
    jungle: string,
    games: number,
    winrate: number,
) {
    data.championData[bottom].statsByRole[Role.Bottom].synergy[Role.Jungle][
        jungle
    ] = { championKey: jungle, games, wins: games * winrate };
    data.championData[jungle].statsByRole[Role.Jungle].synergy[Role.Bottom][
        bottom
    ] = { championKey: bottom, games, wins: games * winrate };
}

const PRIORS = {
    champion: 1000,
    duo: 2000,
    laneMatchup: 600,
    crossMatchup: 1600,
};

/**
 * Bottom laners "A" and a weaker "B", and in the jungle a strong "S", a plain "W", and "R"
 * played there a handful of times: an off-role pick.
 */
function pools(synergy: (data: Dataset) => void, strong = 0.53): PoolData {
    const data = dataset({
        A: [{ role: Role.Bottom, games: 100_000, winrate: 0.5 }],
        B: [{ role: Role.Bottom, games: 100_000, winrate: 0.49 }],
        S: [{ role: Role.Jungle, games: 20_000, winrate: strong }],
        W: [{ role: Role.Jungle, games: 20_000, winrate: 0.5 }],
        R: [
            { role: Role.Jungle, games: 50, winrate: 0.5 },
            { role: Role.Support, games: 50_000, winrate: 0.5 },
        ],
        F: [{ role: Role.Jungle, games: 160_000, winrate: 0.49 }],
    });
    synergy(data);
    return { patch: data, month: data, priors: PRIORS };
}

const forA = (data: PoolData, pool: string[], exclude?: Set<string>) =>
    pairHint(data, {
        row: { championKey: "A", role: Role.Bottom },
        other: { role: Role.Jungle, pool },
        rowSide: "mine",
        exclude,
    });

describe("pairHintSigmas", () => {
    it("is 1.96 for two and grows with the pool, slower than a range", () => {
        expect(pairHintSigmas(1)).toBe(1.96);
        expect(pairHintSigmas(2)).toBe(1.96);
        expect(pairHintSigmas(10)).toBeCloseTo(2.686, 3);
        expect(pairHintSigmas(11)).toBeCloseTo((2.686 + 2.743) / 2, 3);
        expect(pairHintSigmas(100)).toBe(2.892);
    });
});

describe("pairHint", () => {
    it("names the pair that beats the pool's strongest by more than luck", () => {
        // 30000 games at 58 % together: a synergy no luck makes
        const data = pools((d) => together(d, "A", "W", 30_000, 0.58));
        const hint = forA(data, ["S", "W"])!;
        expect(hint.championKey).toBe("W");
        expect(hint.reference.theirs.championKey).toBe("S");
        expect(hint.gap).toBeGreaterThan(2 * hint.gapError);
    });

    it("says nothing when the pool's strongest also makes the best pair", () => {
        const data = pools(() => {});
        expect(forA(data, ["S", "W"])).toBeUndefined();
    });

    it("says nothing when the better pair is within the luck of the games", () => {
        // 1000 games at 55 %: W's pair tops S's, but by less than the bar
        const data = pools((d) => together(d, "A", "W", 1000, 0.55), 0.505);
        const options = {
            row: { championKey: "A", role: Role.Bottom },
            other: { role: Role.Jungle, pool: ["S", "W"] },
            rowSide: "mine" as const,
        };
        const loose = pairHint(data, { ...options, sigmas: 0 })!;
        expect(loose.championKey).toBe("W");
        expect(loose.gap).toBeLessThan(2 * loose.gapError);
        expect(pairHint(data, options)).toBeUndefined();
    });

    it("leaves out the champions banned, picked or hovered", () => {
        const data = pools((d) => together(d, "A", "W", 30_000, 0.58));
        expect(forA(data, ["S", "W"], new Set(["W"]))).toBeUndefined();
        // With S gone, W is the pool's strongest left: nothing to change
        expect(forA(data, ["S", "W", "F"], new Set(["S"]))).toBeUndefined();
    });

    it("leaves out a champion played off-role, under the pickrate floor", () => {
        // R's 50 jungle games: a pickrate of 0.04 %, whatever its synergy
        const data = pools((d) => together(d, "A", "R", 30_000, 0.58));
        expect(
            pairHint(data, {
                row: { championKey: "A", role: Role.Bottom },
                other: { role: Role.Jungle, pool: ["S", "R"] },
                rowSide: "mine",
                minPickrate: 0,
            })?.championKey,
        ).toBe("R");
        expect(forA(data, ["S", "R"])).toBeUndefined();
    });

    it("reads the pair the other way round for the partner's rows", () => {
        const data = pools((d) => together(d, "B", "W", 30_000, 0.6));
        // A jungle row, and your bottom pool: B makes the pair with W
        const hint = pairHint(data, {
            row: { championKey: "W", role: Role.Jungle },
            other: { role: Role.Bottom, pool: ["A", "B"] },
            rowSide: "theirs",
        })!;
        expect(hint.championKey).toBe("B");
        expect(hint.pair.theirs.championKey).toBe("W");
    });
});

const game = (gameId: number, me: string, partner: string): DuoGame => ({
    gameId,
    playedAt: gameId,
    duration: 1800,
    win: true,
    me: { championKey: me, kills: 0, deaths: 0, assists: 0 },
    partner: { championKey: partner, kills: 0, deaths: 0, assists: 0 },
});

describe("duoRolePool", () => {
    it("keeps the champions played in the role, most played first", () => {
        const games = [
            game(1, "A", "S"),
            game(2, "A", "W"),
            game(3, "B", "W"),
            game(4, "A", "R"),
        ];
        // Game 4: the partner went support with R
        const roles = {
            4: { me: { role: Role.Bottom }, partner: { role: Role.Support } },
        };
        expect(
            duoRolePool(games, roles, "partner", Role.Jungle, Role.Jungle),
        ).toEqual(["W", "S"]);
        expect(
            duoRolePool(games, roles, "me", Role.Bottom, Role.Bottom),
        ).toEqual(["A", "B"]);
        // A game not read yet counts in the planned role
        expect(
            duoRolePool(games, {}, "partner", Role.Jungle, Role.Jungle),
        ).toEqual(["W", "S", "R"]);
    });
});
