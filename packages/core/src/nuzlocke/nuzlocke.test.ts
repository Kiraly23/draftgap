import { describe, expect, it } from "bun:test";
import { Role } from "../models/Role";
import { LcuGame } from "../focus/lcu-games";
import { Dataset } from "../models/dataset/Dataset";
import {
    chanceToReach,
    drawRunStarters,
    drawStarters,
    encounterOrder,
    normalizeRun,
    nuzlockeStake,
    NuzlockeGame,
    NuzlockeRun,
    parseNuzlockeGame,
    pendingNuzlockeGameIds,
    replayRun,
    WINS_PER_ARENA,
} from "./nuzlocke";
import { decodeRunCode, encodeRunCode } from "./share";

const KOGMAW = "96";
const JINX = "222";
const ASHE = "22";
const CAITLYN = "51";
const THRESH = "412";
const LULU = "117";
const AHRI = "103";
const ZED = "238";
const MALPHITE = "54";

const bottom = (...keys: string[]) =>
    keys.map((championKey) => ({ championKey, role: Role.Bottom }));

const run = (overrides: Partial<NuzlockeRun> = {}): NuzlockeRun => ({
    startedAt: 1000,
    mode: "lane",
    roles: [Role.Bottom],
    starters: bottom(KOGMAW, ASHE),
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

// Lulu is a support nobody plays bottom; Ahri and Zed are played mid only
const canPlay = (key: string, role: Role) => {
    if (key === LULU) return role === Role.Support;
    if (key === AHRI || key === ZED) return role === Role.Middle;
    return role === Role.Bottom;
};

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
        expect(state.journal[0]).toMatchObject({
            kind: "win",
            capture: { championKey: JINX, role: Role.Bottom },
        });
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
            run({ starters: bottom(KOGMAW, JINX) }),
            [
                game(KOGMAW, true, {
                    [Role.Bottom]: JINX,
                    [Role.Support]: CAITLYN,
                }),
            ],
            canPlay,
        );
        expect(state.journal[0]).toMatchObject({
            capture: { championKey: CAITLYN },
        });
    });

    it("captures nothing when the fallback is not played bottom", () => {
        const state = replayRun(
            run({ starters: bottom(KOGMAW, JINX) }),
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
        const state = replayRun(run(), [game(KOGMAW, true, {})], canPlay);
        expect(state.journal[0]).toMatchObject({ missed: "unknown" });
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
                    {
                        type: "revive",
                        championKey: KOGMAW,
                        role: Role.Bottom,
                        at: 1_000_000,
                    },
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
                    {
                        type: "capture",
                        championKey: JINX,
                        role: Role.Bottom,
                        at: 1_000_000,
                    },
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

    it("records a capture without anything to pay as made by hand", () => {
        const state = replayRun(
            run({
                actions: [
                    {
                        type: "capture",
                        championKey: JINX,
                        role: Role.Bottom,
                        at: 2000,
                    },
                ],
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
                actions: [
                    {
                        type: "kill",
                        championKey: ASHE,
                        role: Role.Bottom,
                        at: 1001,
                    },
                ],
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

describe("replayRun over several roles", () => {
    const twoRoles = () =>
        run({
            roles: [Role.Bottom, Role.Middle],
            starters: [
                { championKey: KOGMAW, role: Role.Bottom },
                { championKey: AHRI, role: Role.Middle },
            ],
        });

    it("captures for the role played", () => {
        const state = replayRun(
            twoRoles(),
            [game(AHRI, true, { [Role.Middle]: ZED }, { role: Role.Middle })],
            canPlay,
        );
        expect(state.journal[0]).toMatchObject({
            capture: { championKey: ZED, role: Role.Middle },
        });
        expect(state.box.map((c) => c.key).sort()).toEqual(
            [`${KOGMAW}:3`, `${AHRI}:2`, `${ZED}:2`].sort(),
        );
    });

    it("does not count a box champion played off its role", () => {
        const state = replayRun(
            twoRoles(),
            [game(KOGMAW, false, {}, { role: Role.Middle })],
            canPlay,
        );
        expect(state.journal[0]).toMatchObject({
            kind: "outside",
            reason: "offrole",
        });
        expect(state.box).toHaveLength(2);
    });

    it("takes the champion's place when the position could not be read", () => {
        const state = replayRun(
            twoRoles(),
            [game(AHRI, false, {}, { role: undefined })],
            canPlay,
        );
        expect(state.graveyard[0]).toMatchObject({
            championKey: AHRI,
            role: Role.Middle,
        });
    });

    it("needs a role for a capture by hand", () => {
        const state = replayRun(
            run({
                actions: [{ type: "capture", championKey: JINX, at: 2000 }],
            }),
            [],
            canPlay,
        );
        expect(state.box).toHaveLength(2);
    });
});

describe("replayRun in hardcore", () => {
    const hardcore = (overrides: Partial<NuzlockeRun> = {}) =>
        run({
            mode: "hardcore",
            roles: [],
            starters: [{ championKey: MALPHITE }, { championKey: KOGMAW }],
            ...overrides,
        });
    const team = [JINX, THRESH, AHRI, ZED, CAITLYN];

    it("counts a box champion in any position", () => {
        const state = replayRun(
            hardcore(),
            [game(MALPHITE, false, {}, { role: Role.Bottom })],
            canPlay,
        );
        expect(state.losses).toBe(1);
        expect(state.graveyard[0].role).toBeUndefined();
    });

    it("captures one of the five enemies, the same one on every replay", () => {
        const win = game(KOGMAW, true, {}, { enemyTeam: team });
        const first = replayRun(hardcore(), [win], canPlay);
        const again = replayRun(hardcore(), [win], canPlay);

        const capture = (
            first.journal[0] as { capture?: { championKey: string } }
        ).capture;
        expect(team).toContain(capture?.championKey);
        expect(again.journal[0]).toEqual(first.journal[0]);
        // Whatever its role: a support can be captured to play anywhere
        expect(capture?.championKey).toBe(encounterOrder(win)[0]);
    });

    it("draws again past a dupe", () => {
        const win = game(KOGMAW, true, {}, { enemyTeam: team });
        const firstDraw = encounterOrder(win)[0];
        const state = replayRun(
            hardcore({
                starters: [{ championKey: KOGMAW }, { championKey: firstDraw }],
            }),
            [win],
            canPlay,
        );
        expect(state.journal[0]).toMatchObject({
            capture: { championKey: encounterOrder(win)[1] },
        });
    });

    it("draws from the positions read on games from before", () => {
        const win = game(KOGMAW, true, { [Role.Middle]: ZED });
        const state = replayRun(hardcore(), [win], canPlay);
        expect(state.journal[0]).toMatchObject({
            capture: { championKey: ZED },
        });
    });
});

describe("nuzlockeStake", () => {
    // The game being played: not in the history yet
    const live = (
        championKey: string,
        enemies: Partial<Record<Role, string>>,
        overrides: Partial<NuzlockeGame> = {},
    ) => game(championKey, false, enemies, overrides);

    it("names the place a loss kills and the opponent a win captures", () => {
        const r = run();
        const state = replayRun(r, [], canPlay);
        const stake = nuzlockeStake(
            r,
            state,
            live(KOGMAW, { [Role.Bottom]: JINX, [Role.Support]: THRESH }),
            canPlay,
        );
        expect(stake?.kind).toBe("stake");
        if (stake?.kind !== "stake") return;
        expect(stake.place.championKey).toBe(KOGMAW);
        expect(stake.capture).toEqual({
            championKey: JINX,
            role: Role.Bottom,
        });
        expect(stake.arena).toBe(false);
    });

    it("agrees with the replay once the game is won", () => {
        const r = run();
        const before = replayRun(r, [], canPlay);
        const played = live(KOGMAW, {
            [Role.Bottom]: ASHE,
            [Role.Support]: THRESH,
        });
        const stake = nuzlockeStake(r, before, played, canPlay);
        const after = replayRun(r, [{ ...played, win: true }], canPlay);
        const won = after.journal.find((e) => e.kind === "win");
        expect(stake?.kind === "stake" && stake.capture).toEqual(
            won?.kind === "win" ? won.capture : undefined,
        );
    });

    it("says a game outside the box does not count", () => {
        const r = run();
        const state = replayRun(r, [], canPlay);
        expect(nuzlockeStake(r, state, live(JINX, {}), canPlay)).toEqual({
            kind: "outside",
            reason: "absent",
        });
        expect(
            nuzlockeStake(
                r,
                state,
                live(KOGMAW, {}, { role: Role.Middle }),
                canPlay,
            ),
        ).toEqual({ kind: "outside", reason: "offrole" });
    });

    it("tells when the next win opens an arena", () => {
        const r = run();
        const wins = Array.from({ length: WINS_PER_ARENA - 1 }, () =>
            game(KOGMAW, true),
        );
        const state = replayRun(r, wins, canPlay);
        const stake = nuzlockeStake(r, state, live(KOGMAW, {}), canPlay);
        expect(stake?.kind === "stake" && stake.arena).toBe(true);
    });

    it("draws the hardcore encounter of this very game", () => {
        const r = run({
            mode: "hardcore",
            roles: [],
            starters: [{ championKey: MALPHITE }],
        });
        const team = [JINX, THRESH, AHRI, ZED, CAITLYN];
        const played = live(MALPHITE, {}, { enemyTeam: team });
        const stake = nuzlockeStake(
            r,
            replayRun(r, [], canPlay),
            played,
            canPlay,
        );
        expect(stake?.kind === "stake" && stake.capture).toEqual({
            championKey: encounterOrder(played)[0],
        });
    });

    it("has nothing at stake for a wiped run", () => {
        const r = run({ starters: bottom(KOGMAW) });
        const state = replayRun(r, [game(KOGMAW, false)], canPlay);
        expect(state.wiped).toBe(true);
        expect(
            nuzlockeStake(r, state, live(KOGMAW, {}), canPlay),
        ).toBeUndefined();
    });
});

describe("normalizeRun", () => {
    it("brings a run with a single role to the current shape", () => {
        const normalized = normalizeRun({
            startedAt: 1000,
            role: Role.Bottom,
            starters: [KOGMAW, ASHE],
            actions: [{ type: "revive", championKey: KOGMAW, at: 2000 }],
            ignoredGames: [5],
            nicknames: { [KOGMAW]: "Gérard" },
            onlyBox: false,
        });
        expect(normalized).toEqual({
            startedAt: 1000,
            mode: "lane",
            roles: [Role.Bottom],
            starters: bottom(KOGMAW, ASHE),
            actions: [
                {
                    type: "revive",
                    championKey: KOGMAW,
                    role: Role.Bottom,
                    at: 2000,
                },
            ],
            ignoredGames: [5],
            nicknames: { [`${KOGMAW}:${Role.Bottom}`]: "Gérard" },
            onlyBox: false,
        });
    });

    it("keeps a current run as it is", () => {
        const current = run({
            roles: [Role.Bottom, Role.Middle],
            starters: [
                { championKey: KOGMAW, role: Role.Bottom },
                { championKey: AHRI, role: Role.Middle },
            ],
            nicknames: { [`${AHRI}:${Role.Middle}`]: "Renarde" },
        });
        expect(normalizeRun(current)).toEqual(current);
    });

    it("rejects what is not a run", () => {
        expect(normalizeRun(null)).toBeUndefined();
        expect(normalizeRun({ startedAt: 1, starters: [] })).toBeUndefined();
        expect(
            normalizeRun({ startedAt: 1, roles: [9], starters: [KOGMAW] }),
        ).toBeUndefined();
        expect(
            normalizeRun({
                startedAt: 1,
                roles: [Role.Bottom],
                starters: ["<script>"],
            }),
        ).toBeUndefined();
    });
});

describe("run codes", () => {
    const owner = { puuid: "abc-DEF_123", name: "Duo#EUW" };

    it("carry a run to a premade and back", () => {
        const shared = {
            owner,
            run: run({ onlyBox: false, nicknames: { "96:3": "Gérard" } }),
            sharedAt: 5000,
        };
        const decoded = decodeRunCode(encodeRunCode(shared));
        expect(decoded).toEqual({
            owner,
            // The owner's own table filter does not travel
            run: { ...shared.run, onlyBox: true },
            sharedAt: 5000,
        });
    });

    it("are found inside a pasted message", () => {
        const code = encodeRunCode({ owner, run: run(), sharedAt: 1 });
        expect(
            decodeRunCode(`voilà ma run : ${code} bonne chance`)?.owner,
        ).toEqual(owner);
    });

    it("reject anything else", () => {
        expect(decodeRunCode("bonjour")).toBeUndefined();
        expect(decodeRunCode("NZL1.pas-du-json")).toBeUndefined();
        const badOwner = encodeRunCode({
            owner: { puuid: "../../lol-chat", name: "x" },
            run: run(),
            sharedAt: 1,
        });
        expect(decodeRunCode(badOwner)).toBeUndefined();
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
            // Two enemies read mid: neither is kept by position
            enemies: { [Role.Bottom]: "222", [Role.Support]: "117" },
            enemyTeam: ["222", "117", "103", "238"],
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

describe("drawRunStarters", () => {
    // Ten champions played in every role, the same amount
    const dataset = {
        championData: Object.fromEntries(
            Array.from({ length: 10 }, (_, i) => [
                `${i}`,
                {
                    key: `${i}`,
                    statsByRole: Object.fromEntries(
                        [0, 1, 2, 3, 4].map((r) => [r, { games: 100 }]),
                    ),
                },
            ]),
        ),
    } as unknown as Dataset;

    it("never draws a champion twice across roles", () => {
        const drawn = drawRunStarters(dataset, "lane", [
            Role.Middle,
            Role.Bottom,
            Role.Support,
        ]);
        expect(drawn).toHaveLength(9);
        expect(new Set(keys(drawn)).size).toBe(9);
    });

    it("keeps the starters of the roles still in the run", () => {
        const first = drawRunStarters(dataset, "lane", [Role.Bottom]);
        const next = drawRunStarters(
            dataset,
            "lane",
            [Role.Middle, Role.Bottom],
            undefined,
            Math.random,
            first,
        );
        expect(next.filter((s) => s.role === Role.Bottom)).toEqual(first);
        const middle = next.filter((s) => s.role === Role.Middle);
        expect(middle).toHaveLength(3);
        expect(keys(middle).some((k) => keys(first).includes(k))).toBe(false);
    });

    it("drops the starters of a role taken out", () => {
        const first = drawRunStarters(dataset, "lane", [
            Role.Middle,
            Role.Bottom,
        ]);
        const next = drawRunStarters(
            dataset,
            "lane",
            [Role.Bottom],
            undefined,
            Math.random,
            first,
        );
        expect(next).toEqual(first.filter((s) => s.role === Role.Bottom));
    });

    it("draws three champions without a role in hardcore", () => {
        const drawn = drawRunStarters(dataset, "hardcore", []);
        expect(drawn).toHaveLength(3);
        expect(drawn.every((s) => s.role === undefined)).toBe(true);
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
