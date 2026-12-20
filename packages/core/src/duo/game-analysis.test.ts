import { describe, expect, it } from "bun:test";
import { LcuGame, LcuTimeline, LcuTimelineEvent } from "../focus/lcu-games";
import { Role } from "../models/Role";
import {
    DuoGameAnalysis,
    Takeaway,
    Tone,
    analyzeDuoGame,
    baselineOf,
    gameTakeaways,
    headlineTakeaway,
} from "./game-analysis";

/*
 * Two teams laid out on the map so the positions are read from it: ids 1-5
 * are blue, 6-10 red, each in top, jungle, middle, bottom, support order.
 * You are 4, blue's bottom laner, with 2, blue's jungler; 9 is your lane
 * opponent and 7 the enemy jungler.
 */
const ROLES = [Role.Top, Role.Jungle, Role.Middle, Role.Bottom, Role.Support];
const SPOTS: Record<number, { x: number; y: number }> = {
    [Role.Top]: { x: 1000, y: 13000 },
    [Role.Jungle]: { x: 5000, y: 6000 },
    [Role.Middle]: { x: 7000, y: 7000 },
    [Role.Bottom]: { x: 13000, y: 1500 },
    [Role.Support]: { x: 12500, y: 2000 },
};
const ME = "me";
const DUO = "duo";
const roleOf = (id: number) => ROLES[(id - 1) % 5];
const MIN = 60_000;

type Fixture = {
    minutes?: number;
    win?: boolean;
    /** Extra gold a minute, by participant. */
    pace?: Record<number, number>;
    events?: LcuTimelineEvent[];
    stats?: Record<number, Record<string, number>>;
};

function fixture({
    minutes = 25,
    win = true,
    pace = {},
    events = [],
    stats = {},
}: Fixture = {}) {
    const ids = Array.from({ length: 10 }, (_, i) => i + 1);
    const game: LcuGame = {
        gameId: 1,
        gameDuration: minutes * 60,
        queueId: 420,
        participants: ids.map((id) => ({
            participantId: id,
            teamId: id <= 5 ? 100 : 200,
            championId: 100 + id,
            spell1Id: roleOf(id) === Role.Jungle ? 11 : 4,
            spell2Id: 14,
            stats: {
                win: id <= 5 ? win : !win,
                kills: 2,
                deaths: 2,
                assists: 2,
                totalMinionsKilled: roleOf(id) === Role.Support ? 30 : 180,
                neutralMinionsKilled: roleOf(id) === Role.Jungle ? 150 : 0,
                goldEarned: 10_000,
                totalDamageDealtToChampions: 10_000,
                visionScore: 25,
                visionWardsBoughtInGame: 2,
                ...stats[id],
            },
        })),
        participantIdentities: ids.map((id) => ({
            participantId: id,
            player: { puuid: id === 4 ? ME : id === 2 ? DUO : `p${id}` },
        })),
    };
    const timeline: LcuTimeline = {
        frames: Array.from({ length: minutes + 1 }, (_, m) => ({
            timestamp: m * MIN + 20,
            participantFrames: Object.fromEntries(
                ids.map((id) => [
                    String(id),
                    {
                        participantId: id,
                        totalGold: 500 + m * (400 + (pace[id] ?? 0)),
                        xp: m * 400,
                        minionsKilled: roleOf(id) === Role.Support ? m : m * 7,
                        jungleMinionsKilled:
                            roleOf(id) === Role.Jungle ? m * 5 : 0,
                        position: SPOTS[roleOf(id)],
                    },
                ]),
            ),
            events: events.filter(
                (e) => Math.floor((e.timestamp ?? 0) / MIN) === m,
            ),
        })),
    };
    return { game, timeline };
}

const kill = (
    at: number,
    killerId: number,
    victimId: number,
    assists: number[] = [],
): LcuTimelineEvent => ({
    type: "CHAMPION_KILL",
    timestamp: at * 1000,
    killerId,
    victimId,
    assistingParticipantIds: assists,
});

function analyze(f: Fixture = {}) {
    const { game, timeline } = fixture(f);
    return analyzeDuoGame(game, timeline, ME, DUO)!;
}

describe("analyzeDuoGame", () => {
    it("reads each lane against its opponent, from the map", () => {
        const a = analyze({ pace: { 4: 30, 2: -20 } });
        expect(a.me.role).toBe(Role.Bottom);
        expect(a.me.opponentKey).toBe("109");
        expect(a.me.at10).toEqual({ gold: 300, cs: 0, xp: 0 });
        expect(a.me.at15?.gold).toBe(450);
        expect(a.me.cs10).toBe(70);
        expect(a.partner.role).toBe(Role.Jungle);
        expect(a.partner.opponentKey).toBe("107");
        expect(a.partner.at15?.gold).toBe(-300);
    });

    it("leaves the 15-minute lane out of a game that ended before", () => {
        const a = analyze({ minutes: 14 });
        expect(a.me.at10).toBeDefined();
        expect(a.me.at15).toBeUndefined();
    });

    it("reads the shares of the team", () => {
        const a = analyze({
            stats: { 4: { totalDamageDealtToChampions: 30_000, kills: 6 } },
        });
        // 30k of 70k damage; 6 + 2 of 14 kills
        expect(a.me.damageShare).toBeCloseTo(30 / 70);
        expect(a.me.killParticipation).toBeCloseTo(8 / 14);
        expect(a.me.csPerMinute).toBeCloseTo(180 / 25);
        expect(a.me.visionPerMinute).toBeCloseTo(1);
    });

    it("tells a gank and a traded death", () => {
        const a = analyze({
            events: [
                kill(300, 9, 4, [7]), // ganked at 5:00
                kill(310, 1, 6), // answered 10 s later
                kill(1000, 9, 4), // after the lane, not answered
            ],
        });
        expect(a.me.deathReads).toEqual([
            { at: 300, by: ["109", "107"], gank: true, traded: true },
            { at: 1000, by: ["109"], gank: false, traded: false },
        ]);
    });

    it("counts the ganks both ways during the lane only", () => {
        const a = analyze({
            events: [
                kill(240, 4, 9, [2, 5]), // your jungler's gank
                kill(400, 7, 5, [9]), // theirs, on your support
                kill(900, 4, 10, [2]), // after 14 minutes
            ],
        });
        expect(a.gankKills).toBe(1);
        expect(a.gankedKills).toBe(1);
        expect(a.killsTogether).toBe(2);
    });

    it("scores each of you against the lobby", () => {
        const a = analyze({
            pace: { 4: 200 },
            stats: {
                4: {
                    kills: 12,
                    deaths: 1,
                    assists: 8,
                    totalDamageDealtToChampions: 40_000,
                    visionScore: 40,
                },
            },
            events: [kill(300, 4, 9, [5])],
        });
        expect(a.me.score?.rank).toBe(1);
        expect(a.me.score?.badge).toBe("mvp");
        expect(a.partner.score?.score).toBeLessThan(a.me.score!.score);
        expect(a.me.score!.parts.find((p) => p.id === "lane")!.value).toBe(1);
    });

    it("counts your jungler's lane-phase kills by lane", () => {
        const a = analyze({
            events: [
                kill(200, 2, 6), // top, the jungler on his own
                kill(260, 1, 6, [2]), // top again
                kill(300, 3, 8, [2]), // mid
                kill(330, 4, 9), // bot, without him
                kill(400, 2, 7), // their jungler, not a lane
                kill(900, 2, 8), // after the lane
            ],
        });
        expect(a.jungleGanks).toEqual({ top: 2, middle: 1, bot: 0 });
    });

    it("credits an objective to the one who took it", () => {
        const a = analyze({
            events: [
                {
                    type: "ELITE_MONSTER_KILL",
                    timestamp: 400_000,
                    killerId: 2,
                    monsterType: "DRAGON",
                },
                {
                    type: "ELITE_MONSTER_KILL",
                    timestamp: 500_000,
                    killerId: 4,
                    monsterType: "HORDE",
                },
                {
                    type: "ELITE_MONSTER_KILL",
                    timestamp: 600_000,
                    killerId: 7,
                    monsterType: "DRAGON",
                },
            ],
        });
        expect(a.partner.objectivesTaken).toBe(1);
        expect(a.me.objectivesTaken).toBe(1);
    });

    it("gives each objective to the team that took it", () => {
        const a = analyze({
            events: [
                {
                    type: "ELITE_MONSTER_KILL",
                    timestamp: 400_000,
                    killerId: 2,
                    monsterType: "DRAGON",
                },
                {
                    type: "ELITE_MONSTER_KILL",
                    timestamp: 1_300_000,
                    killerId: 7,
                    monsterType: "BARON_NASHOR",
                },
                // A building's team is the one that lost it
                {
                    type: "BUILDING_KILL",
                    timestamp: 800_000,
                    killerId: 4,
                    buildingType: "TOWER_BUILDING",
                    teamId: 200,
                },
                {
                    type: "BUILDING_KILL",
                    timestamp: 900_000,
                    killerId: 0,
                    buildingType: "TOWER_BUILDING",
                    teamId: 100,
                },
                // Logged with no killer: nobody's
                {
                    type: "ELITE_MONSTER_KILL",
                    timestamp: 950_000,
                    killerId: 0,
                    monsterType: "RIFTHERALD",
                },
            ],
        });
        expect(a.objectives.heralds).toEqual({ ours: 0, theirs: 0 });
        expect(a.objectives.dragons).toEqual({ ours: 1, theirs: 0 });
        expect(a.objectives.barons).toEqual({ ours: 0, theirs: 1 });
        expect(a.objectives.towers).toEqual({ ours: 1, theirs: 1 });
        expect(a.moments.map((m) => m.kind)).toEqual([
            "dragon",
            "tower",
            "tower",
            "baron",
        ]);
    });

    it("follows the team gold minute by minute", () => {
        const a = analyze({ pace: { 1: 100, 6: 40 } });
        expect(a.goldDiff[0]).toBe(0);
        expect(a.goldDiff[10]).toBe(600);
    });

    it("reads nothing when you were not together", () => {
        const { game, timeline } = fixture();
        expect(analyzeDuoGame(game, timeline, ME, "p7")).toBeUndefined();
        expect(analyzeDuoGame(game, timeline, ME, "nobody")).toBeUndefined();
    });

    it("still reads a game without its timeline", () => {
        const { game } = fixture();
        game.participants![3].timeline = { lane: "BOTTOM", role: "CARRY" };
        game.participants![8].timeline = { lane: "BOTTOM", role: "CARRY" };
        const a = analyzeDuoGame(game, undefined, ME, DUO)!;
        expect(a.me.opponentKey).toBe("109");
        expect(a.me.at10).toBeUndefined();
        expect(a.goldDiff).toEqual([]);
    });
});

describe("headlineTakeaway", () => {
    const lane = (tone: Tone): Takeaway => ({
        kind: "lane",
        tone,
        lead: tone === "good" ? 800 : -800,
        minute: 15,
    });
    const swing: Takeaway = {
        kind: "swing",
        tone: "bad",
        from: 19,
        to: 22,
        gold: 5740,
        deaths: 6,
        lost: ["tower"],
    };
    const ganks: Takeaway = { kind: "ganks", tone: "good", ours: 3, theirs: 2 };

    it("tells how a loss slipped away rather than the lane it won", () => {
        expect(headlineTakeaway([lane("good"), ganks, swing], false)).toBe(
            swing,
        );
    });

    it("puts a thrown lead before the stretch where it went", () => {
        const thrown: Takeaway = { kind: "throw", tone: "bad", lead: 3000 };
        expect(headlineTakeaway([swing, thrown], false)).toBe(thrown);
    });

    it("tells how a win was taken", () => {
        const comeback: Takeaway = {
            kind: "comeback",
            tone: "good",
            deficit: 2500,
        };
        expect(headlineTakeaway([lane("bad"), comeback], true)).toBe(comeback);
        expect(headlineTakeaway([lane("good"), ganks], true)!.kind).toBe(
            "lane",
        );
    });

    it("falls back to the first takeaway when none points the result's way", () => {
        expect(headlineTakeaway([lane("good")], false)!.kind).toBe("lane");
        expect(headlineTakeaway([], true)).toBeUndefined();
    });
});

describe("gameTakeaways", () => {
    const kinds = (a: DuoGameAnalysis) =>
        gameTakeaways(a).map((t) => `${t.kind}:${t.tone}`);

    it("calls a lane won from 300 gold at 15 minutes", () => {
        expect(kinds(analyze({ pace: { 4: 20 } }))).toContain("lane:good");
        expect(kinds(analyze({ pace: { 4: 10 } }))).toContain("lane:neutral");
        expect(kinds(analyze({ pace: { 9: 20 } }))).toContain("lane:bad");
    });

    it("flags a CS gap past what a matchup explains", () => {
        const a = analyze();
        a.me.at10 = { gold: 0, cs: -22, xp: 0 };
        expect(gameTakeaways(a)[0]).toMatchObject({
            kind: "lane",
            tone: "bad",
            csGap: 22,
        });
    });

    it("praises a clean lane and counts the deaths in a bad one", () => {
        expect(kinds(analyze())).toContain("laneDeaths:good");
        const a = analyze({
            events: [kill(200, 9, 4, [7]), kill(500, 10, 4)],
        });
        expect(gameTakeaways(a)).toContainEqual({
            kind: "laneDeaths",
            tone: "bad",
            deaths: 2,
            ganked: 1,
        });
    });

    it("finds where the game turned, not its last fight", () => {
        const a = analyze({ win: false });
        a.goldDiff = [0, 500, 1000, 2500, 2400, 300, -200, -400, -4000];
        a.teamDeaths = [250, 290, 500];
        const swing = gameTakeaways(a).find((t) => t.kind === "swing");
        // 3 → 6 loses 2 700, the last three minutes 4 300: past half of it
        expect(swing).toMatchObject({ from: 3, to: 6, gold: 2700, deaths: 2 });
        expect(kinds(a)).toContain("throw:bad");
    });

    it("tells a comeback", () => {
        const a = analyze({ win: true });
        a.goldDiff = [0, -1000, -2500, -500, 1000];
        expect(kinds(a)).toContain("comeback:good");
    });

    it("flags deaths that bought nothing", () => {
        const a = analyze({
            events: [kill(900, 9, 4), kill(1100, 9, 4), kill(1300, 8, 4)],
        });
        expect(gameTakeaways(a)).toContainEqual({
            kind: "dryDeaths",
            tone: "bad",
            dry: 3,
            deaths: 3,
        });
    });

    it("compares to your average only once it means something", () => {
        const a = analyze();
        const low = {
            ...a,
            me: { ...a.me, csPerMinute: a.me.csPerMinute * 0.7 },
        };
        const others = Array.from({ length: 5 }, () => a);
        expect(
            gameTakeaways(low, baselineOf(others.slice(0, 4))).some(
                (t) => t.kind === "versus",
            ),
        ).toBe(false);
        expect(gameTakeaways(low, baselineOf(others))).toContainEqual(
            expect.objectContaining({
                kind: "versus",
                tone: "bad",
                metric: "csPerMinute",
            }),
        );
    });
});
