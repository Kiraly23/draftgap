import { describe, expect, it } from "bun:test";
import { Role } from "../models/Role";
import { Dataset } from "../models/dataset/Dataset";
import { ChampionData } from "../models/dataset/ChampionData";
import { defaultChampionRoleData } from "../models/dataset/ChampionRoleData";
import { ratingToWinrate, winrateToRating } from "../rating/ratings";
import { AnalyzeDraftConfig } from "./analysis";
import { analyzeDraftExtra, DraftExtraAnalysis } from "./extra-analysis";
import {
    BOT_LANE_GAP,
    botLaneOf,
    damageMixOf,
    jungleOf,
    LANE_LEAN,
    lanesForJungler,
    LOPSIDED_DAMAGE,
    TEMPO_SHIFT,
    TEMPO_SHIFT_STRONG,
    tempoOf,
} from "./game-plan";

type Line = {
    role: Role;
    games?: number;
    winrate?: number;
    damage?: [physical: number, magic: number, true: number];
};

/** Champions with the roles given only, and no matchups unless set. */
function dataset(champions: Record<string, Line[]>): Dataset {
    const championData: Record<string, ChampionData> = {};
    for (const [key, lines] of Object.entries(champions)) {
        const statsByRole = Object.fromEntries(
            [0, 1, 2, 3, 4].map((role) => [role, defaultChampionRoleData()]),
        ) as ChampionData["statsByRole"];
        for (const line of lines) {
            const games = line.games ?? 1000;
            statsByRole[line.role].games = games;
            statsByRole[line.role].wins = games * (line.winrate ?? 0.5);
            if (line.damage) {
                const [physical, magic, trueDamage] = line.damage;
                statsByRole[line.role].damageProfile = {
                    physical,
                    magic,
                    true: trueDamage,
                };
            }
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

/** Sets how `ally` does against `enemy`, both ways round. */
function matchup(
    data: Dataset,
    ally: [Role, string],
    enemy: [Role, string],
    games: number,
    winrate: number,
) {
    const [allyRole, allyKey] = ally;
    const [enemyRole, enemyKey] = enemy;
    data.championData[allyKey].statsByRole[allyRole].matchup[enemyRole][
        enemyKey
    ] = { championKey: enemyKey, games, wins: games * winrate };
    data.championData[enemyKey].statsByRole[enemyRole].matchup[allyRole][
        allyKey
    ] = { championKey: allyKey, games, wins: games * (1 - winrate) };
}

const config: AnalyzeDraftConfig = {
    ignoreChampionWinrates: false,
    riskLevel: "medium",
    minGames: 0,
};

const points = (rating: number) => (ratingToWinrate(rating) - 0.5) * 100;
/** The rating that makes `value` winrate points. */
const ratingOf = (value: number) => winrateToRating(0.5 + value / 100);

/** A hand-made extra analysis: the team's total rating by game length. */
function extra(totals: number[], jungle?: number[]): DraftExtraAnalysis {
    return {
        ratingByTime: totals.map((totalRating, i) => ({
            totalRating,
            championResults: jungle
                ? [{ championKey: "j", role: Role.Jungle, rating: jungle[i] }]
                : [],
        })),
    };
}

/** Curves whose gaps against a flat enemy are the given points. */
const curve = (...gaps: number[]) => extra(gaps.map(ratingOf));
const flat = extra([0, 0, 0, 0, 0]);

describe("tempoOf", () => {
    it("reads a team that wins the short games as early", () => {
        const tempo = tempoOf(curve(6, 3, 0, -3, -6), flat);
        expect(tempo.side).toBe("early");
        expect(tempo.shift).toBeCloseTo(-12, 6);
        expect(tempo.strong).toBe(false);
        expect(tempo.gaps).toHaveLength(5);
        expect(tempo.gaps[0]).toBeCloseTo(6, 6);
    });

    it("reads a team that wins the long games as late", () => {
        const tempo = tempoOf(curve(-6, -3, 0, 3, 6), flat);
        expect(tempo.side).toBe("late");
        expect(tempo.shift).toBeCloseTo(12, 6);
        expect(tempo.strong).toBe(false);
    });

    it("sees nothing to plan around when the curves run together", () => {
        const tempo = tempoOf(curve(2, 1, 0, 1, 2), flat);
        expect(tempo.side).toBe("even");
        expect(tempo.strong).toBe(false);
        expect(tempo.turn).toBeUndefined();
    });

    it("marks a shift past the strong threshold", () => {
        const tempo = tempoOf(curve(-12, -6, 0, 6, 12), flat);
        expect(tempo.side).toBe("late");
        expect(tempo.shift).toBeCloseTo(24, 6);
        expect(tempo.strong).toBe(true);
        expect(tempoOf(curve(12, 6, 0, -6, -12), flat).strong).toBe(true);
    });

    it("changes side exactly at the thresholds", () => {
        const at = (shift: number) =>
            tempoOf(curve(-shift / 2, 0, 0, 0, shift / 2), flat);
        expect(at(TEMPO_SHIFT - 0.01).side).toBe("even");
        expect(at(TEMPO_SHIFT + 0.01).side).toBe("late");
        expect(at(TEMPO_SHIFT_STRONG - 0.01).strong).toBe(false);
        expect(at(TEMPO_SHIFT_STRONG + 0.01).strong).toBe(true);
    });

    it("finds the game length where the lead changes hands", () => {
        const tempo = tempoOf(curve(8, 4, -2, -5, -9), flat);
        expect(tempo.turn).toBe(2);
        // Behind first and ahead after: the same turn the other way round
        expect(tempoOf(curve(-8, -4, 2, 5, 9), flat).turn).toBe(2);
        // Never behind: no turn
        expect(tempoOf(curve(8, 6, 4, 2, 1), flat).turn).toBeUndefined();
    });

    it("does not call touching zero a turn", () => {
        // Level in one game length, ahead on both sides of it
        const tempo = tempoOf(curve(5, 0, 5, 6, 7), flat);
        expect(tempo.turn).toBeUndefined();
        // Level in the middle of a real change still turns after it
        expect(tempoOf(curve(5, 0, -5, -6, -7), flat).turn).toBe(2);
    });

    it("compares against the enemy's curve, not against zero", () => {
        const tempo = tempoOf(
            extra([40, 30, 20, 10, 0]),
            extra([40, 30, 20, 10, 0]),
        );
        expect(tempo.side).toBe("even");
        expect(tempo.shift).toBeCloseTo(0, 9);
        expect(tempo.gaps.every((g) => g === 0)).toBe(true);
    });

    it("stays finite for two empty teams", () => {
        const data = dataset({});
        const empty = analyzeDraftExtra(
            data,
            data,
            new Map(),
            new Map(),
            config,
        );
        const tempo = tempoOf(empty, empty);
        expect(tempo.side).toBe("even");
        expect(tempo.strong).toBe(false);
        expect(tempo.turn).toBeUndefined();
        expect(tempo.gaps.every(Number.isFinite)).toBe(true);
    });

    it("reads champions the dataset does not know as no signal", () => {
        const data = dataset({});
        const team = new Map([[Role.Top, "ghost"]]);
        const extraOfGhost = analyzeDraftExtra(
            data,
            data,
            team,
            new Map(),
            config,
        );
        const tempo = tempoOf(extraOfGhost, extraOfGhost);
        expect(tempo.gaps.every(Number.isFinite)).toBe(true);
        expect(tempo.side).toBe("even");
    });
});

describe("damageMixOf", () => {
    const team = (...damage: [number, number, number][]) => {
        const lines = Object.fromEntries(
            damage.map((d, i) => [
                String(i + 1),
                [{ role: i as Role, damage: d }],
            ]),
        );
        const data = dataset(lines);
        const picks = new Map(
            damage.map((_, i) => [i as Role, String(i + 1)] as const),
        );
        return { data, picks };
    };

    it("gives each type's share of the whole", () => {
        const { data, picks } = team([50, 30, 20], [50, 30, 20]);
        const mix = damageMixOf(data, picks)!;
        expect(mix.physical).toBeCloseTo(0.5, 9);
        expect(mix.magic).toBeCloseTo(0.3, 9);
        expect(mix.true).toBeCloseTo(0.2, 9);
        expect(mix.physical + mix.magic + mix.true).toBeCloseTo(1, 9);
        expect(mix.lopsided).toBeUndefined();
    });

    it("calls a mix lopsided from the threshold up", () => {
        const at = team([72, 28, 0]);
        expect(damageMixOf(at.data, at.picks)!.lopsided).toBe("physical");
        expect(LOPSIDED_DAMAGE).toBe(0.72);

        const below = team([71, 29, 0]);
        expect(damageMixOf(below.data, below.picks)!.lopsided).toBeUndefined();

        const magic = team([10, 90, 0]);
        expect(damageMixOf(magic.data, magic.picks)!.lopsided).toBe("magic");
    });

    it("counts true damage in the whole, so it can hide a lopsided mix", () => {
        const { data, picks } = team([60, 10, 30]);
        const mix = damageMixOf(data, picks)!;
        expect(mix.physical).toBeCloseTo(0.6, 9);
        expect(mix.lopsided).toBeUndefined();
    });

    it("has no mix for an empty team or champions without a profile", () => {
        const { data } = team([50, 50, 0]);
        expect(damageMixOf(data, new Map())).toBeUndefined();
        expect(
            damageMixOf(data, new Map([[Role.Top, "ghost"]])),
        ).toBeUndefined();

        // Known champion, no damage recorded yet
        const blank = dataset({ "1": [{ role: Role.Top }] });
        expect(damageMixOf(blank, new Map([[Role.Top, "1"]]))).toBeUndefined();
    });

    it("ignores the champions it does not know and keeps the others", () => {
        const { data } = team([80, 20, 0]);
        const mix = damageMixOf(
            data,
            new Map([
                [Role.Top, "1"],
                [Role.Jungle, "ghost"],
            ]),
        )!;
        expect(mix.physical).toBeCloseTo(0.8, 9);
        expect(mix.lopsided).toBe("physical");
    });
});

describe("botLaneOf", () => {
    const you: [Role, string] = [Role.Bottom, "10"];
    const partner: [Role, string] = [Role.Support, "11"];
    const foe: [Role, string] = [Role.Bottom, "20"];
    const foeSupport: [Role, string] = [Role.Support, "21"];

    const lanes = () =>
        dataset({
            "10": [{ role: Role.Bottom }],
            "11": [{ role: Role.Support }],
            "20": [{ role: Role.Bottom }],
            "21": [{ role: Role.Support }],
        });

    it("adds up the four pairs of the two-against-two", () => {
        const data = lanes();
        matchup(data, you, foe, 20000, 0.6);
        matchup(data, partner, foeSupport, 20000, 0.55);
        const read = botLaneOf(
            data,
            new Map([you, partner]),
            new Map([foe, foeSupport]),
            config,
        )!;
        expect(read).toBeDefined();
        expect(read.rating).toBeGreaterThan(0);
        expect(read.games).toBe(0); // the cross pairs have no games

        // Against the same lane the other way round, the sign flips
        const flipped = botLaneOf(
            data,
            new Map([foe, foeSupport]),
            new Map([you, partner]),
            config,
        )!;
        expect(flipped.rating).toBeCloseTo(-read.rating, 6);
        expect(read.ratingStdError).toBeGreaterThan(0);
    });

    it("takes the thinnest pair as the games to trust", () => {
        const data = lanes();
        matchup(data, you, foe, 20000, 0.6);
        matchup(data, partner, foeSupport, 300, 0.5);
        const read = botLaneOf(
            data,
            new Map([you, partner]),
            new Map([foe, foeSupport]),
            config,
        )!;
        // The cross pairs have no games at all
        expect(read.games).toBe(0);

        matchup(data, you, foeSupport, 400, 0.5);
        matchup(data, partner, foe, 500, 0.5);
        const full = botLaneOf(
            data,
            new Map([you, partner]),
            new Map([foe, foeSupport]),
            config,
        )!;
        expect(full.games).toBe(300);
    });

    it("needs a bottom laner on both sides", () => {
        const data = lanes();
        expect(
            botLaneOf(data, new Map([partner]), new Map([foe]), config),
        ).toBeUndefined();
        expect(
            botLaneOf(data, new Map([you]), new Map([foeSupport]), config),
        ).toBeUndefined();
        expect(botLaneOf(data, new Map(), new Map(), config)).toBeUndefined();
    });

    it("still reads the lane with a support missing on either side", () => {
        const data = lanes();
        matchup(data, you, foe, 20000, 0.6);
        const alone = botLaneOf(data, new Map([you]), new Map([foe]), config)!;
        expect(alone.rating).toBeGreaterThan(0);
        expect(alone.games).toBe(20000);
        expect(alone.plan?.partner).toBeUndefined();
        expect(alone.plan?.enemySupport).toBeUndefined();

        const oneSided = botLaneOf(
            data,
            new Map([you, partner]),
            new Map([foe]),
            config,
        )!;
        expect(oneSided.rating).toBeCloseTo(alone.rating, 6);
    });

    it("stays finite when no pair has a single game", () => {
        const data = lanes();
        const read = botLaneOf(
            data,
            new Map([you, partner]),
            new Map([foe, foeSupport]),
            config,
        )!;
        expect(read.games).toBe(0);
        expect(Number.isFinite(read.rating)).toBe(true);
        expect(Number.isFinite(read.ratingStdError)).toBe(true);
        expect(read.rating).toBeCloseTo(0, 9);
    });

    it("stays finite when the champions are not in the dataset", () => {
        const data = dataset({});
        const read = botLaneOf(
            data,
            new Map([[Role.Bottom, "ghost"]]),
            new Map([[Role.Bottom, "phantom"]]),
            config,
        )!;
        expect(read).toBeDefined();
        expect(read.rating).toBeCloseTo(0, 9);
        expect(Number.isFinite(read.ratingStdError)).toBe(true);
        expect(read.games).toBe(0);
        expect(read.plan).toBeUndefined();
    });

    it("names the lane's kind from the champions' ids", () => {
        const data = lanes();
        data.championData["10"].id = "Jinx";
        data.championData["20"].id = "Lucian";
        data.championData["11"].id = "Lulu";
        data.championData["21"].id = "Leona";
        const read = botLaneOf(
            data,
            new Map([you, partner]),
            new Map([foe, foeSupport]),
            config,
        )!;
        expect(read.plan).toEqual({
            you: "scaler",
            enemy: "bully",
            edge: "behind",
            partner: "enchanter",
            enemySupport: "engage",
        });
    });

    it("exposes a lane gap threshold under the jungle's", () => {
        expect(BOT_LANE_GAP).toBeGreaterThan(0);
    });
});

describe("jungleOf", () => {
    const you: [Role, string] = [Role.Jungle, "30"];
    const foe: [Role, string] = [Role.Jungle, "40"];
    const jungle = () =>
        dataset({
            "30": [{ role: Role.Jungle }],
            "40": [{ role: Role.Jungle }],
        });

    it("reads the matchup and who is stronger early", () => {
        const data = jungle();
        matchup(data, you, foe, 20000, 0.54);
        const read = jungleOf(
            data,
            new Map([you]),
            new Map([foe]),
            config,
            extra([0, 0, 0, 0, 0], [50, 0, 0, 0, 0]),
            extra([0, 0, 0, 0, 0], [-50, 0, 0, 0, 0]),
        )!;
        expect(read.rating).toBeGreaterThan(0);
        expect(read.games).toBe(20000);
        expect(read.earlyGap).toBeCloseTo(points(100), 9);
        expect(read.earlyGap).toBeGreaterThan(0);
    });

    it("uses the shortest games only for the early gap", () => {
        const data = jungle();
        const read = jungleOf(
            data,
            new Map([you]),
            new Map([foe]),
            config,
            extra([0, 0, 0, 0, 0], [0, 90, 90, 90, 90]),
            extra([0, 0, 0, 0, 0], [0, 0, 0, 0, 0]),
        )!;
        expect(read.earlyGap).toBeCloseTo(0, 9);
    });

    it("has no read without a jungler on both sides", () => {
        const data = dataset({
            "30": [{ role: Role.Jungle }],
            "40": [{ role: Role.Top }],
        });
        const a = extra([0, 0, 0, 0, 0], [0, 0, 0, 0, 0]);
        expect(
            jungleOf(data, new Map(), new Map([foe]), config, a, a),
        ).toBeUndefined();
        expect(
            jungleOf(data, new Map([you]), new Map(), config, a, a),
        ).toBeUndefined();
        expect(
            jungleOf(
                data,
                new Map([you]),
                new Map([[Role.Top, "40"]]),
                config,
                a,
                a,
            ),
        ).toBeUndefined();
    });

    it("counts a jungler missing from the curves as no early edge", () => {
        const data = jungle();
        const read = jungleOf(
            data,
            new Map([you]),
            new Map([foe]),
            config,
            extra([0, 0, 0, 0, 0]),
            extra([0, 0, 0, 0, 0]),
        )!;
        expect(read.earlyGap).toBe(0);
    });

    it("stays finite for junglers the dataset does not know", () => {
        const data = dataset({});
        const read = jungleOf(
            data,
            new Map([[Role.Jungle, "ghost"]]),
            new Map([[Role.Jungle, "phantom"]]),
            config,
            extra([0, 0, 0, 0, 0], [0, 0, 0, 0, 0]),
            extra([0, 0, 0, 0, 0], [0, 0, 0, 0, 0]),
        )!;
        expect(Number.isFinite(read.rating)).toBe(true);
        expect(Number.isFinite(read.ratingStdError)).toBe(true);
        expect(read.games).toBe(0);
        expect(read.earlyGap).toBe(0);
    });
});

describe("lanesForJungler", () => {
    const lanes = () =>
        dataset({
            "1": [{ role: Role.Top }],
            "2": [{ role: Role.Middle }],
            "3": [{ role: Role.Bottom }],
            "4": [{ role: Role.Support }],
            "5": [{ role: Role.Top }],
            "6": [{ role: Role.Middle }],
            "7": [{ role: Role.Bottom }],
            "8": [{ role: Role.Support }],
        });
    const team = new Map<Role, string>([
        [Role.Top, "1"],
        [Role.Middle, "2"],
        [Role.Bottom, "3"],
        [Role.Support, "4"],
    ]);
    const enemy = new Map<Role, string>([
        [Role.Top, "5"],
        [Role.Middle, "6"],
        [Role.Bottom, "7"],
        [Role.Support, "8"],
    ]);

    it("says which lanes win, which lose, and puts the winners first", () => {
        const data = lanes();
        matchup(data, [Role.Top, "1"], [Role.Top, "5"], 20000, 0.56);
        matchup(data, [Role.Middle, "2"], [Role.Middle, "6"], 20000, 0.44);
        const read = lanesForJungler(data, team, enemy, config);
        expect(read.map((l) => l.lane)).toEqual(["top", "bot", "middle"]);
        expect(read[0].lean).toBe("winning");
        expect(read[2].lean).toBe("losing");
        expect(read[1].lean).toBe("even");
    });

    it("calls a small or uncertain gap even", () => {
        const data = lanes();
        // Beyond the threshold, but on too few games to tell
        matchup(data, [Role.Top, "1"], [Role.Top, "5"], 60, 0.6);
        const read = lanesForJungler(data, team, enemy, config);
        const top = read.find((l) => l.lane === "top")!;
        expect(Math.abs(top.points)).toBeGreaterThan(0);
        expect(top.lean).toBe("even");
        expect(LANE_LEAN).toBeGreaterThan(0);
    });

    it("leaves out a lane until both sides have picked it", () => {
        const data = lanes();
        const partial = new Map(enemy);
        partial.delete(Role.Middle);
        const read = lanesForJungler(data, team, partial, config);
        expect(read.map((l) => l.lane).sort()).toEqual(["bot", "top"]);
    });
});
