import { describe, expect, it } from "bun:test";
import { Role } from "../models/Role";
import { Dataset } from "../models/dataset/Dataset";
import {
    damageShares,
    laneMatchups,
    lineUp,
    parseGameflowSession,
    positionOf,
} from "./live-game";

const JINX = "222";
const KAISA = "145";
const THRESH = "412";
const LULU = "117";
const AHRI = "103";
const LEE_SIN = "64";
const MALPHITE = "54";

const ME = "me-puuid";

/** Games in each role, top to support. */
const champion = (
    key: string,
    games: [number, number, number, number, number],
    damage = { magic: 0, physical: 1, true: 0 },
) => ({
    key,
    id: key,
    name: key,
    statsByRole: Object.fromEntries(
        games.map((g, role) => [
            role,
            {
                games: g,
                wins: g / 2,
                matchup: { 0: {}, 1: {}, 2: {}, 3: {}, 4: {} },
                damageProfile: damage,
            },
        ]),
    ),
});

const dataset = (() => {
    const data = {
        [JINX]: champion(JINX, [0, 0, 10, 1000, 0]),
        [KAISA]: champion(KAISA, [0, 0, 20, 1000, 0], {
            magic: 0.4,
            physical: 0.6,
            true: 0,
        }),
        [THRESH]: champion(THRESH, [0, 0, 0, 0, 1000], {
            magic: 0.7,
            physical: 0.2,
            true: 0.1,
        }),
        [LULU]: champion(LULU, [0, 0, 50, 0, 1000], {
            magic: 1,
            physical: 0,
            true: 0,
        }),
        [AHRI]: champion(AHRI, [0, 0, 1000, 0, 0], {
            magic: 1,
            physical: 0,
            true: 0,
        }),
        [LEE_SIN]: champion(LEE_SIN, [30, 1000, 0, 0, 0]),
        [MALPHITE]: champion(MALPHITE, [1000, 0, 0, 0, 40], {
            magic: 0.8,
            physical: 0.2,
            true: 0,
        }),
    };
    const jinx = data[JINX].statsByRole[Role.Bottom] as unknown as {
        matchup: Record<number, Record<string, unknown>>;
    };
    jinx.matchup[Role.Bottom][KAISA] = {
        championKey: KAISA,
        games: 2000,
        wins: 980,
    };
    jinx.matchup[Role.Support][THRESH] = {
        championKey: THRESH,
        games: 1500,
        wins: 760,
    };
    return { championData: data } as unknown as Dataset;
})();

const session = (overrides: Record<string, unknown> = {}) => ({
    phase: "InProgress",
    gameData: {
        gameId: 7212345678,
        queue: { id: 420 },
        teamOne: [
            { championId: 54, puuid: "a", selectedPosition: "TOP" },
            { championId: 145, puuid: "b", selectedPosition: "BOTTOM" },
            { championId: 412, puuid: "c", selectedPosition: "UTILITY" },
        ],
        teamTwo: [
            { championId: 222, puuid: ME, selectedPosition: "BOTTOM" },
            { championId: 0, puuid: "d", selectedPosition: "UTILITY" },
        ],
        playerChampionSelections: [{ puuid: "d", championId: 117 }],
        ...overrides,
    },
});

describe("parseGameflowSession", () => {
    it("reads the game from your side", () => {
        const game = parseGameflowSession(session(), ME);
        expect(game?.gameId).toBe(7212345678);
        expect(game?.queueId).toBe(420);
        expect(game?.me).toEqual({
            championKey: JINX,
            position: Role.Bottom,
            puuid: ME,
        });
        expect(game?.allies.map((p) => p.championKey)).toEqual([JINX, LULU]);
        expect(game?.enemies.map((p) => p.position)).toEqual([
            Role.Top,
            Role.Bottom,
            Role.Support,
        ]);
    });

    it("takes a missing champion from the picks", () => {
        const game = parseGameflowSession(session(), ME);
        expect(game?.allies[1].championKey).toBe(LULU);
    });

    it("is undefined outside a game or without you in it", () => {
        expect(
            parseGameflowSession({ ...session(), phase: "Lobby" }, ME),
        ).toBeUndefined();
        expect(parseGameflowSession(session(), "someone-else")).toBeUndefined();
        expect(
            parseGameflowSession(session({ gameId: "7212345678" }), ME),
        ).toBeUndefined();
        expect(parseGameflowSession(null, ME)).toBeUndefined();
    });

    it("leaves a position out when the game gives none", () => {
        const game = parseGameflowSession(
            session({
                teamTwo: [{ championId: 222, puuid: ME, selectedPosition: "" }],
            }),
            ME,
        );
        expect(game?.me.position).toBeUndefined();
    });
});

describe("lineUp", () => {
    it("keeps the positions the game gave", () => {
        const line = lineUp(dataset, [
            { championKey: KAISA, position: Role.Bottom },
            { championKey: THRESH, position: Role.Support },
        ]);
        expect(line.comp.get(Role.Bottom)).toBe(KAISA);
        expect(line.guessed.size).toBe(0);
    });

    it("guesses the others from how often each plays a role", () => {
        const line = lineUp(dataset, [
            { championKey: MALPHITE },
            { championKey: LEE_SIN },
            { championKey: AHRI },
            { championKey: KAISA },
            { championKey: LULU },
        ]);
        expect(positionOf(line, KAISA)).toBe(Role.Bottom);
        expect(positionOf(line, LULU)).toBe(Role.Support);
        expect(positionOf(line, AHRI)).toBe(Role.Middle);
        expect(line.guessed.size).toBe(5);
    });

    it("places a given position first and guesses around it", () => {
        // Lulu said mid: Ahri is pushed elsewhere, but stays a guess
        const line = lineUp(dataset, [
            { championKey: LULU, position: Role.Middle },
            { championKey: AHRI },
            { championKey: THRESH },
        ]);
        expect(line.comp.get(Role.Middle)).toBe(LULU);
        expect(line.guessed.has(Role.Middle)).toBe(false);
        expect(positionOf(line, THRESH)).toBe(Role.Support);
    });

    it("leaves out a champion the dataset does not know", () => {
        const line = lineUp(dataset, [{ championKey: "9999" }]);
        expect(line.comp.size).toBe(0);
    });
});

describe("laneMatchups", () => {
    const enemies = lineUp(dataset, [
        { championKey: KAISA, position: Role.Bottom },
        { championKey: THRESH },
        { championKey: AHRI, position: Role.Middle },
    ]);

    it("faces both enemies of the bottom lane", () => {
        expect(laneMatchups(dataset, JINX, Role.Bottom, enemies)).toEqual([
            {
                championKey: KAISA,
                role: Role.Bottom,
                guessed: false,
                games: 2000,
                wins: 980,
            },
            {
                championKey: THRESH,
                role: Role.Support,
                guessed: true,
                games: 1500,
                wins: 760,
            },
        ]);
    });

    it("faces the lane opponent alone elsewhere", () => {
        const matchups = laneMatchups(dataset, AHRI, Role.Middle, enemies);
        expect(matchups.map((m) => m.championKey)).toEqual([AHRI]);
        expect(matchups[0].games).toBe(0);
    });
});

describe("damageShares", () => {
    it("splits a team's damage by kind", () => {
        const shares = damageShares(
            dataset,
            new Map([
                [Role.Bottom, KAISA],
                [Role.Support, THRESH],
            ]),
        );
        expect(shares?.physical).toBeCloseTo(0.4);
        expect(shares?.magic).toBeCloseTo(0.55);
        expect(shares?.true).toBeCloseTo(0.05);
    });

    it("is undefined for an empty team", () => {
        expect(damageShares(dataset, new Map())).toBeUndefined();
    });
});
