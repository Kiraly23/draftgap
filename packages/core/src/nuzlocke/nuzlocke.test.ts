import { describe, expect, it } from "bun:test";
import { Role } from "../models/Role";
import { LcuGame } from "../focus/lcu-games";
import {
    chanceToReach,
    drawStarters,
    NuzlockeGame,
    NuzlockeRun,
    parseNuzlockeGame,
    pendingNuzlockeGameIds,
    replayRun,
    WINS_PER_ARENA,
} from "./nuzlocke";

const KOGMAW = "96";
const JINX = "222";
const ASHE = "22";
const CAITLYN = "51";
const THRESH = "412";
const LULU = "117";
const AHRI = "103";

const run = (overrides: Partial<NuzlockeRun> = {}): NuzlockeRun => ({
    startedAt: 1000,
    role: Role.Bottom,
    starters: [KOGMAW, ASHE],
    actions: [],
    ignoredGames: [],
    nicknames: {},
    onlyBox: true,
    ...overrides,
});

let nextId = 1;
const game = (
    championKey: string,
    win: boolean,
    enemies: Partial<Record<Role, string>> = {},
    overrides: Partial<NuzlockeGame> = {},
): NuzlockeGame => {
    const id = nextId++;
    return {
        gameId: id,
        playedAt: 1000 + id * 10,
        championKey,
        win,
        role: Role.Bottom,
        enemies,
        pentaKill: false,
        ...overrides,
    };
};

// Lulu is a support nobody plays bottom
const canPlay = (key: string) => key !== LULU && key !== AHRI;

const keys = (champions: { championKey: string }[]) =>
    champions.map((c) => c.championKey).sort();

describe("replayRun", () => {
    it("starts with the starters", () => {
        const state = replayRun(run(), [], canPlay);
        expect(keys(state.box)).toEqual([ASHE, KOGMAW].sort());
        expect(state.peak).toBe(2);
        expect(state.wiped).toBe(false);
    });

    it("captures the lane opponent on a win", () => {
        const state = replayRun(
            run(),
            [
                game(KOGMAW, true, {
                    [Role.Bottom]: JINX,
                    [Role.Support]: THRESH,
                }),
            ],
            canPlay,
        );
        expect(keys(state.box)).toEqual([ASHE, JINX, KOGMAW].sort());
        expect(state.journal[0]).toMatchObject({ kind: "win", capture: JINX });
        expect(state.box.find((c) => c.championKey === KOGMAW)?.wins).toBe(1);
    });

    it("kills the champion on a loss, and names who it lost to", () => {
        const state = replayRun(
            run(),
            [game(KOGMAW, false, { [Role.Bottom]: CAITLYN })],
            canPlay,
        );
        expect(keys(state.box)).toEqual([ASHE]);
        expect(state.graveyard[0]).toMatchObject({
            championKey: KOGMAW,
            killedBy: CAITLYN,
            losses: 1,
        });
    });

    it("falls back on the enemy support when the opponent is a dupe", () => {
        const state = replayRun(
            run({ starters: [KOGMAW, JINX] }),
            [
                game(KOGMAW, true, {
                    [Role.Bottom]: JINX,
                    [Role.Support]: CAITLYN,
                }),
            ],
            canPlay,
        );
        expect(state.journal[0]).toMatchObject({ capture: CAITLYN });
    });

    it("captures nothing when the fallback is not played bottom", () => {
        const state = replayRun(
            run({ starters: [KOGMAW, JINX] }),
            [game(KOGMAW, true, { [Role.Bottom]: JINX, [Role.Support]: LULU })],
            canPlay,
        );
        expect(state.box).toHaveLength(2);
        expect(state.journal[0]).toMatchObject({ missed: "dupe" });
    });

    it("counts a dead champion as a dupe", () => {
        const state = replayRun(
            run(),
            [
                game(KOGMAW, false, { [Role.Bottom]: CAITLYN }),
                game(ASHE, true, { [Role.Bottom]: KOGMAW }),
            ],
            canPlay,
        );
        expect(state.journal[0]).toMatchObject({ missed: "dupe" });
        expect(keys(state.box)).toEqual([ASHE]);
    });

    it("says why a win captured nothing", () => {
        const state = replayRun(
            run(),
            [
                game(KOGMAW, true, {}),
                // Autofilled mid: the mid laner is not played bottom
                game(
                    ASHE,
                    true,
                    { [Role.Middle]: AHRI },
                    { role: Role.Middle },
                ),
            ],
            canPlay,
        );
        expect(state.journal[1]).toMatchObject({ missed: "unknown" });
        expect(state.journal[0]).toMatchObject({ missed: "offrole" });
    });

    it("leaves out games on a champion outside the box, and ignored games", () => {
        const misread = game(KOGMAW, false, { [Role.Bottom]: CAITLYN });
        const state = replayRun(
            run({ ignoredGames: [misread.gameId] }),
            [game(CAITLYN, false), misread],
            canPlay,
        );
        expect(state.box).toHaveLength(2);
        expect(state.losses).toBe(0);
        expect(state.journal.map((e) => e.kind)).toEqual([
            "outside",
            "ignored",
        ]);
    });

    it("leaves out games played before the run", () => {
        const state = replayRun(
            run(),
            [game(KOGMAW, false, {}, { playedAt: 10 })],
            canPlay,
        );
        expect(state.journal).toHaveLength(0);
    });

    it("earns a revive at each arena and spends it", () => {
        const wins = Array.from({ length: WINS_PER_ARENA }, () =>
            game(ASHE, true, {}),
        );
        const loss = game(KOGMAW, false, {}, { playedAt: 1001 });
        const state = replayRun(
            run({
                actions: [
                    { type: "revive", championKey: KOGMAW, at: 1_000_000 },
                ],
            }),
            [loss, ...wins],
            canPlay,
        );
        expect(state.arenas).toBe(1);
        expect(state.revives).toBe(0);
        expect(state.journal[0]).toMatchObject({ kind: "revive", spent: true });
        expect(keys(state.box)).toEqual([ASHE, KOGMAW].sort());
        expect(state.box.find((c) => c.championKey === KOGMAW)?.losses).toBe(1);
    });

    it("turns a pentakill into a capture of your choice", () => {
        const state = replayRun(
            run({
                actions: [
                    { type: "capture", championKey: JINX, at: 1_000_000 },
                ],
            }),
            [game(KOGMAW, false, {}, { pentaKill: true })],
            canPlay,
        );
        expect(state.freeCaptures).toBe(0);
        expect(state.box.find((c) => c.championKey === JINX)?.origin).toBe(
            "shiny",
        );
    });

    it("records a capture or revive without anything to pay as made by hand", () => {
        const state = replayRun(
            run({
                actions: [{ type: "capture", championKey: JINX, at: 2000 }],
            }),
            [],
            canPlay,
        );
        expect(state.box.find((c) => c.championKey === JINX)?.origin).toBe(
            "manual",
        );
        expect(state.journal[0]).toMatchObject({ spent: false });
    });

    it("wipes when the box empties with nothing to bring a champion back", () => {
        const state = replayRun(
            run(),
            [game(KOGMAW, false), game(ASHE, false), game(JINX, true)],
            canPlay,
        );
        expect(state.box).toHaveLength(0);
        expect(state.wiped).toBe(true);
        expect(state.journal[0].kind).toBe("outside");
    });

    it("is not wiped while a revive is left", () => {
        const state = replayRun(
            run({
                actions: [{ type: "kill", championKey: ASHE, at: 1001 }],
            }),
            [
                ...Array.from({ length: WINS_PER_ARENA }, () =>
                    game(KOGMAW, true, {}),
                ),
                game(KOGMAW, false),
            ],
            canPlay,
        );
        expect(state.box).toHaveLength(0);
        expect(state.revives).toBe(1);
        expect(state.wiped).toBe(false);
    });
});

describe("parseNuzlockeGame", () => {
    const ME = "me";
    const seat = (
        id: number,
        team: number,
        champion: number,
        lane: string,
        role: string,
    ) => ({
        participantId: id,
        teamId: team,
        championId: champion,
        spell1Id: 4,
        spell2Id: 7,
        stats: { win: team === 100, pentaKills: id === 1 ? 1 : 0 },
        timeline: { lane, role },
    });
    const lcuGame = (overrides: Partial<LcuGame> = {}): LcuGame => ({
        gameId: 42,
        gameCreation: 5000,
        gameDuration: 1800,
        queueId: 400,
        participants: [
            seat(1, 100, 96, "BOTTOM", "CARRY"),
            seat(2, 100, 412, "BOTTOM", "SUPPORT"),
            seat(3, 200, 222, "BOTTOM", "CARRY"),
            seat(4, 200, 117, "BOTTOM", "SUPPORT"),
            seat(5, 200, 103, "MIDDLE", "SOLO"),
            seat(6, 200, 238, "MIDDLE", "SOLO"),
        ],
        participantIdentities: [1, 2, 3, 4, 5, 6].map((id) => ({
            participantId: id,
            player: { puuid: id === 1 ? ME : `p${id}` },
        })),
        ...overrides,
    });

    it("reads your champion, the result and the enemies by position", () => {
        const parsed = parseNuzlockeGame(lcuGame(), undefined, ME);
        expect(parsed).toEqual({
            gameId: 42,
            playedAt: 5000,
            championKey: "96",
            win: true,
            role: Role.Bottom,
            // Two enemies read mid: neither is kept
            enemies: { [Role.Bottom]: "222", [Role.Support]: "117" },
            pentaKill: true,
        });
    });

    it("leaves out remakes and other modes", () => {
        expect(
            parseNuzlockeGame(lcuGame({ gameDuration: 200 }), undefined, ME),
        ).toBeUndefined();
        expect(
            parseNuzlockeGame(lcuGame({ queueId: 450 }), undefined, ME),
        ).toBeUndefined();
    });
});

describe("pendingNuzlockeGameIds", () => {
    it("keeps the new rift games since the start", () => {
        const history: LcuGame[] = [
            { gameId: 1, gameCreation: 500, gameDuration: 1500, queueId: 420 },
            { gameId: 2, gameCreation: 1500, gameDuration: 1500, queueId: 420 },
            { gameId: 3, gameCreation: 1600, gameDuration: 1500, queueId: 450 },
            { gameId: 4, gameCreation: 1700, gameDuration: 100, queueId: 420 },
            { gameId: 5, gameCreation: 1800, gameDuration: 1500, queueId: 400 },
        ];
        expect(pendingNuzlockeGameIds(history, 1000, new Set([5]))).toEqual([
            2,
        ]);
    });
});

describe("drawStarters", () => {
    it("draws distinct champions", () => {
        const drawn = drawStarters(["a", "b", "c", "d", "e"], 3);
        expect(new Set(drawn).size).toBe(3);
    });

    it("draws what there is when the pool is small", () => {
        expect(drawStarters(["a"], 3)).toEqual(["a"]);
    });
});

describe("chanceToReach", () => {
    it("is size over target at even odds", () => {
        expect(chanceToReach(3, 10, 0.5)).toBeCloseTo(0.3);
    });

    it("grows with the winrate", () => {
        expect(chanceToReach(3, 10, 0.52)).toBeCloseTo(0.387, 2);
        expect(chanceToReach(3, 10, 0.48)).toBeLessThan(0.3);
    });

    it("is settled at the edges", () => {
        expect(chanceToReach(0, 10, 0.6)).toBe(0);
        expect(chanceToReach(10, 10, 0.4)).toBe(1);
    });
});
