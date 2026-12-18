import { describe, expect, it } from "bun:test";
import { Role } from "../models/Role";
import {
    CS_GAP,
    DuoGameAnalysis,
    GAME_ANALYSIS_VERSION,
    LANE_LEAD,
    LaneDiff,
    MIN_BASELINE_GAMES,
    PlayerRead,
    SWING_GOLD,
    THROW_GOLD,
    Takeaway,
    analyzeDuoGame,
    baselineOf,
    gameTakeaways,
    headlineTakeaway,
} from "./game-analysis";
import {
    championOf,
    kill,
    puuidOf,
    rift,
} from "../focus/lcu-fixtures.test-util";

const ME = puuidOf(4);
const PARTNER = puuidOf(5);

// analyzeDuoGame

describe("analyzeDuoGame: who is in the game", () => {
    it("is undefined when either player is missing", () => {
        const { game, timeline } = rift();
        expect(analyzeDuoGame(game, timeline, "nobody", PARTNER)).toBeUndefined();
        expect(analyzeDuoGame(game, timeline, ME, "nobody")).toBeUndefined();
        expect(analyzeDuoGame({}, undefined, ME, PARTNER)).toBeUndefined();
    });

    it("is undefined when the two were on opposite teams", () => {
        const { game, timeline } = rift();
        expect(analyzeDuoGame(game, timeline, ME, puuidOf(9))).toBeUndefined();
    });

    it("is undefined for a player whose participant has no id", () => {
        const { game, timeline } = rift({
            patch: (id, p) => (id === 4 ? { ...p, participantId: undefined } : p),
        });
        game.participantIdentities![3].participantId = undefined;
        expect(analyzeDuoGame(game, timeline, ME, PARTNER)).toBeUndefined();
    });
});

describe("analyzeDuoGame: without a timeline", () => {
    it("reads the scoreboard and leaves the timeline figures empty", () => {
        const { game } = rift();
        const a = analyzeDuoGame(game, undefined, ME, PARTNER)!;
        expect(a.version).toBe(GAME_ANALYSIS_VERSION);
        expect(a.goldDiff).toEqual([]);
        expect(a.moments).toEqual([]);
        expect(a.teamDeaths).toEqual([]);
        expect(a.gankKills).toBe(0);
        expect(a.me.at10).toBeUndefined();
        expect(a.me.at15).toBeUndefined();
        expect(a.me.cs10).toBeUndefined();
        expect(a.me.deathReads).toEqual([]);
        expect(a.me.role).toBeUndefined();
        expect(a.me.opponentKey).toBeUndefined();
        expect(a.me.cs).toBe(100);
        expect(a.me.kills).toBe(2);
        expect(a.win).toBe(true);
    });

    it("never produces NaN or Infinity for a game of zero length or empty stats", () => {
        const { game } = rift({
            duration: 0,
            patch: (id, p) => ({ ...p, stats: undefined }),
        });
        game.gameDuration = undefined;
        const a = analyzeDuoGame(game, undefined, ME, PARTNER)!;
        for (const read of [a.me, a.partner]) {
            for (const value of [
                read.csPerMinute,
                read.visionPerMinute,
                read.killParticipation,
                read.damageShare,
                read.goldShare,
            ]) {
                expect(Number.isFinite(value)).toBe(true);
                expect(value).toBe(0);
            }
        }
        expect(a.duration).toBe(0);
        expect(a.win).toBe(false);
    });

    it("never divides by less than one minute: a 90 second remake", () => {
        const { game } = rift({ duration: 30 });
        const a = analyzeDuoGame(game, undefined, ME, PARTNER)!;
        expect(a.duration).toBe(30);
        // 100 creeps over a floor of one minute, not over half of one
        expect(a.me.csPerMinute).toBe(100);
        expect(a.me.visionPerMinute).toBe(20);
        // Past a minute the real length is used
        const longer = analyzeDuoGame(
            rift({ duration: 90 }).game,
            undefined,
            ME,
            PARTNER,
        )!;
        expect(longer.me.csPerMinute).toBeCloseTo(100 / 1.5, 10);
    });

    it("computes shares of the team, not of the game", () => {
        const { game } = rift({
            duration: 1200,
            patch: (id, p) =>
                id === 4
                    ? {
                          ...p,
                          stats: {
                              ...p.stats,
                              kills: 10,
                              assists: 5,
                              goldEarned: 20000,
                              totalDamageDealtToChampions: 30000,
                          },
                      }
                    : p,
        });
        const a = analyzeDuoGame(game, undefined, ME, PARTNER)!;
        // Team: 10 + 4 * 2 = 18 kills; gold 20000 + 4 * 10000
        expect(a.me.killParticipation).toBeCloseTo(15 / 18, 10);
        expect(a.me.goldShare).toBeCloseTo(20000 / 60000, 10);
        expect(a.me.damageShare).toBeCloseTo(30000 / 70000, 10);
        expect(a.me.csPerMinute).toBeCloseTo(100 / 20, 10);
    });

    it("does not read a result for a player without stats", () => {
        const { game } = rift({ blueWins: false });
        expect(analyzeDuoGame(game, undefined, ME, PARTNER)!.win).toBe(false);
    });
});

describe("analyzeDuoGame: lane figures", () => {
    const lane = (over: (id: number, minute: number) => object) =>
        rift({ stats: (id, minute) => over(id, minute) });

    it("reads the roles and the lane opponent from the map", () => {
        const { game, timeline } = rift();
        const a = analyzeDuoGame(game, timeline, ME, PARTNER)!;
        expect(a.me.role).toBe(Role.Bottom);
        expect(a.partner.role).toBe(Role.Support);
        expect(a.me.opponentKey).toBe(String(championOf(9)));
        expect(a.partner.opponentKey).toBe(String(championOf(10)));
        expect(a.me.championKey).toBe(String(championOf(4)));
    });

    it("measures gold, creeps and XP against the opponent at 10 and 15", () => {
        const { game, timeline } = lane((id, minute) => {
            if (id === 4 && minute === 10) {
                return { totalGold: 5000, xp: 6000, minionsKilled: 90 };
            }
            if (id === 9 && minute === 10) {
                return { totalGold: 4500, xp: 6500, minionsKilled: 60 };
            }
            if (id === 4 && minute === 15) return { totalGold: 7000 };
            if (id === 9 && minute === 15) return { totalGold: 7600 };
            return {};
        });
        const a = analyzeDuoGame(game, timeline, ME, PARTNER)!;
        expect(a.me.at10).toEqual({ gold: 500, cs: 30, xp: -500 });
        expect(a.me.at15?.gold).toBe(-600);
        expect(a.me.cs10).toBe(90);
    });

    it("has no lane figures when the game ended before 15 minutes", () => {
        const { game, timeline } = rift({ minutes: 12 });
        const a = analyzeDuoGame(game, timeline, ME, PARTNER)!;
        expect(a.me.at10).toBeDefined();
        expect(a.me.at15).toBeUndefined();
    });

    it("has no lane figures when a frame lacks one of the two laners", () => {
        const { game, timeline } = rift();
        const frame = timeline.frames!.find((f) => f.timestamp === 15 * 60000)!;
        delete frame.participantFrames!["9"];
        const a = analyzeDuoGame(game, timeline, ME, PARTNER)!;
        expect(a.me.at15).toBeUndefined();
        expect(a.me.cs10).toBe(80);
        expect(a.me.at10).toBeDefined();
    });

    it("reads a frame at 9:30 as the 10 minute one, since minutes round", () => {
        const { game, timeline } = rift({ minutes: 12 });
        timeline.frames = timeline.frames!.filter(
            (f) => f.timestamp !== 10 * 60000,
        );
        timeline.frames!.push({
            ...timeline.frames![9],
            timestamp: 9.5 * 60000,
        });
        const a = analyzeDuoGame(game, timeline, ME, PARTNER)!;
        expect(a.me.at10).toBeDefined();
    });

    it("keeps missing numbers in a frame at zero", () => {
        const { game, timeline } = rift();
        const frame = timeline.frames!.find((f) => f.timestamp === 10 * 60000)!;
        frame.participantFrames!["4"] = { participantId: 4 };
        frame.participantFrames!["9"] = { participantId: 9 };
        const a = analyzeDuoGame(game, timeline, ME, PARTNER)!;
        expect(a.me.at10).toEqual({ gold: 0, cs: 0, xp: 0 });
        expect(a.me.cs10).toBe(0);
    });
});

describe("analyzeDuoGame: deaths", () => {
    it("flags a gank when the enemy jungler took part in the lane phase", () => {
        const { game, timeline } = rift({ events: [kill(300, 6, 4, [7])] });
        const a = analyzeDuoGame(game, timeline, ME, PARTNER)!;
        expect(a.me.deathReads).toHaveLength(1);
        const death = a.me.deathReads[0];
        expect(death.at).toBe(300);
        expect(death.gank).toBe(true);
        expect(death.by).toEqual([
            String(championOf(6)),
            String(championOf(7)),
        ]);
    });

    it("does not flag a gank at or after 14 minutes, or by the enemy laners alone", () => {
        const { game, timeline } = rift({
            events: [kill(839, 9, 4), kill(840, 7, 4), kill(841, 7, 4)],
        });
        const reads = analyzeDuoGame(game, timeline, ME, PARTNER)!.me
            .deathReads;
        expect(reads.map((d) => d.gank)).toEqual([false, false, false]);
    });

    it("reads an execution as a death by nobody", () => {
        const { game, timeline } = rift({ events: [kill(200, 0, 4)] });
        const death = analyzeDuoGame(game, timeline, ME, PARTNER)!.me
            .deathReads[0];
        expect(death.by).toEqual([]);
        expect(death.gank).toBe(false);
    });

    it("does not list allies as killers of a death", () => {
        const { game, timeline } = rift({ events: [kill(200, 9, 4, [3, 10])] });
        const death = analyzeDuoGame(game, timeline, ME, PARTNER)!.me
            .deathReads[0];
        expect(death.by).toEqual([
            String(championOf(9)),
            String(championOf(10)),
        ]);
    });

    it("never flags a gank on a jungler's own death", () => {
        const { game, timeline } = rift({ events: [kill(300, 7, 2, [7])] });
        const jungle = analyzeDuoGame(game, timeline, puuidOf(2), ME)!.me;
        expect(jungle.role).toBe(Role.Jungle);
        expect(jungle.deathReads[0].gank).toBe(false);
    });

    it("calls a death traded when an ally kill is within 15 seconds either way", () => {
        const { game, timeline } = rift({
            events: [
                kill(300, 9, 4),
                kill(315, 1, 6),
                kill(600, 9, 4),
                kill(616, 1, 6),
                kill(900, 9, 4),
                kill(885, 1, 6),
                kill(1200, 9, 4),
                // An enemy kill nearby is not a trade
                kill(1205, 9, 3),
            ],
        });
        const reads = analyzeDuoGame(game, timeline, ME, PARTNER)!.me
            .deathReads;
        expect(reads.map((d) => d.traded)).toEqual([true, false, true, false]);
    });

    it("lists the deaths of the whole team and the two of the duo as moments", () => {
        const { game, timeline } = rift({
            events: [
                kill(100, 9, 4),
                kill(200, 9, 5),
                kill(300, 9, 3),
                kill(400, 1, 9),
            ],
        });
        const a = analyzeDuoGame(game, timeline, ME, PARTNER)!;
        expect(a.teamDeaths).toEqual([100, 200, 300]);
        expect(a.moments).toEqual([
            { kind: "death", at: 100, who: "me" },
            { kind: "death", at: 200, who: "partner" },
        ]);
        expect(a.killsTogether).toBe(0);
    });

    it("counts kills both of you took part in once", () => {
        const { game, timeline } = rift({
            events: [
                kill(100, 4, 9, [5]),
                kill(200, 5, 10, [4]),
                kill(300, 4, 8),
                kill(400, 4, 7, [5, 4]),
            ],
        });
        expect(analyzeDuoGame(game, timeline, ME, PARTNER)!.killsTogether).toBe(3);
    });
});

describe("analyzeDuoGame: ganks, objectives and gold", () => {
    it("counts lane-phase bot kills the junglers took part in, per side", () => {
        const { game, timeline } = rift({
            events: [
                kill(300, 4, 9, [2]),
                kill(400, 2, 10),
                // Top laner killed with the jungler: not the bot lane
                kill(500, 2, 6),
                // After the lane phase
                kill(900, 2, 9),
                kill(320, 7, 5),
                kill(330, 6, 4, [7]),
                kill(1000, 7, 4),
            ],
        });
        const a = analyzeDuoGame(game, timeline, ME, PARTNER)!;
        expect(a.gankKills).toBe(2);
        expect(a.gankedKills).toBe(2);
    });

    it("tallies objectives for the side that took them", () => {
        const { game, timeline } = rift({
            events: [
                { type: "ELITE_MONSTER_KILL", timestamp: 300_000, killerId: 2, monsterType: "DRAGON" },
                { type: "ELITE_MONSTER_KILL", timestamp: 400_000, killerId: 7, monsterType: "DRAGON" },
                { type: "ELITE_MONSTER_KILL", timestamp: 500_000, killerId: 7, monsterType: "ELDER_DRAGON" },
                { type: "ELITE_MONSTER_KILL", timestamp: 600_000, killerId: 2, monsterType: "HORDE" },
                { type: "ELITE_MONSTER_KILL", timestamp: 700_000, killerId: 7, monsterType: "RIFTHERALD" },
                { type: "ELITE_MONSTER_KILL", timestamp: 800_000, killerId: 2, monsterType: "BARON_NASHOR" },
                { type: "ELITE_MONSTER_KILL", timestamp: 810_000, killerId: 2, monsterType: "ATAKHAN" },
                // A monster the app does not know is dropped
                { type: "ELITE_MONSTER_KILL", timestamp: 820_000, killerId: 2, monsterType: "MYSTERY" },
                { type: "ELITE_MONSTER_KILL", timestamp: 830_000, killerId: 2 },
                // A building's team is the one that lost it
                { type: "BUILDING_KILL", timestamp: 900_000, teamId: 200, buildingType: "TOWER_BUILDING" },
                { type: "BUILDING_KILL", timestamp: 910_000, teamId: 100, buildingType: "TOWER_BUILDING" },
                { type: "BUILDING_KILL", timestamp: 920_000, teamId: 100, buildingType: "INHIBITOR_BUILDING" },
            ],
        });
        const a = analyzeDuoGame(game, timeline, ME, PARTNER)!;
        expect(a.objectives).toEqual({
            dragons: { ours: 1, theirs: 2 },
            grubs: { ours: 1, theirs: 0 },
            heralds: { ours: 0, theirs: 1 },
            barons: { ours: 1, theirs: 0 },
            towers: { ours: 1, theirs: 1 },
        });
        const kinds = a.moments.map((m) => m.kind);
        // Atakhan and the inhibitor are moments, not tallied
        expect(kinds).toContain("atakhan");
        expect(kinds).toContain("inhibitor");
        expect(kinds).not.toContain("MYSTERY");
        expect(a.moments).toHaveLength(10);
        expect(a.moments[a.moments.length - 1]).toEqual({
            kind: "inhibitor",
            at: 920,
            ours: false,
        });
    });

    it("signs the gold difference by team, one value a frame", () => {
        const { game, timeline } = rift({
            minutes: 4,
            stats: (id, minute) => ({
                totalGold: id <= 5 ? 1000 * minute : 500 * minute,
            }),
        });
        const a = analyzeDuoGame(game, timeline, ME, PARTNER)!;
        expect(a.goldDiff).toEqual([0, 2500, 5000, 7500, 10000]);
    });

    it("gives a flat zero for frames without player frames", () => {
        const { game } = rift();
        const a = analyzeDuoGame(
            game,
            { frames: [{ timestamp: 0 }, { timestamp: 60000, participantFrames: {} }] },
            ME,
            PARTNER,
        )!;
        expect(a.goldDiff).toEqual([0, 0]);
    });

    it("copes with an empty timeline", () => {
        const { game } = rift();
        const a = analyzeDuoGame(game, {}, ME, PARTNER)!;
        expect(a.goldDiff).toEqual([]);
        expect(a.me.at10).toBeUndefined();
    });
});

// gameTakeaways

const read = (over: Partial<PlayerRead> = {}): PlayerRead => ({
    championKey: "222",
    kills: 0,
    deaths: 0,
    assists: 0,
    cs: 0,
    csPerMinute: 0,
    killParticipation: 0,
    damageShare: 0,
    goldShare: 0,
    visionPerMinute: 0,
    controlWards: 0,
    deathReads: [],
    ...over,
});

const analysis = (
    over: Omit<Partial<DuoGameAnalysis>, "me"> & { me?: Partial<PlayerRead> } = {},
): DuoGameAnalysis => ({
    version: GAME_ANALYSIS_VERSION,
    duration: 1800,
    win: true,
    killsTogether: 0,
    gankKills: 0,
    gankedKills: 0,
    objectives: {
        dragons: { ours: 0, theirs: 0 },
        grubs: { ours: 0, theirs: 0 },
        heralds: { ours: 0, theirs: 0 },
        barons: { ours: 0, theirs: 0 },
        towers: { ours: 0, theirs: 0 },
    },
    goldDiff: [],
    moments: [],
    teamDeaths: [],
    partner: read(),
    ...over,
    me: read(over.me),
});

const diff = (gold: number, cs = 0): LaneDiff => ({ gold, cs, xp: 0 });
const kindsOf = (takeaways: Takeaway[]) => takeaways.map((t) => t.kind);
const death = (at: number, traded = false, gank = false) => ({
    at,
    by: [],
    gank,
    traded,
});

describe("gameTakeaways: the lane", () => {
    const laneOf = (me: Partial<PlayerRead>) =>
        gameTakeaways(analysis({ me })).find((t) => t.kind === "lane") as
            | Extract<Takeaway, { kind: "lane" }>
            | undefined;

    it("says nothing about the lane without figures", () => {
        expect(laneOf({})).toBeUndefined();
    });

    it("is won at exactly +300 and lost at exactly -300", () => {
        expect(laneOf({ at15: diff(LANE_LEAD) })?.tone).toBe("good");
        expect(laneOf({ at15: diff(LANE_LEAD - 1) })?.tone).toBe("neutral");
        expect(laneOf({ at15: diff(-LANE_LEAD) })?.tone).toBe("bad");
        expect(laneOf({ at15: diff(-LANE_LEAD + 1) })?.tone).toBe("neutral");
    });

    it("falls back to minute 10 when the game ended before 15", () => {
        const lane = laneOf({ at10: diff(450) });
        expect(lane?.minute).toBe(10);
        expect(lane?.lead).toBe(450);
        expect(laneOf({ at10: diff(450), at15: diff(-50) })?.minute).toBe(15);
    });

    it("blames a creep gap of 20 at 10 minutes, and only from that gap", () => {
        const gap = laneOf({ at10: diff(0, -CS_GAP), at15: diff(0) });
        expect(gap?.tone).toBe("bad");
        expect(gap?.csGap).toBe(CS_GAP);
        const small = laneOf({ at10: diff(0, -CS_GAP + 1), at15: diff(0) });
        expect(small?.tone).toBe("neutral");
        expect(small?.csGap).toBeUndefined();
    });

    it("keeps a won lane good even with a creep gap, and reports the gap", () => {
        const lane = laneOf({ at10: diff(0, -30), at15: diff(600) });
        expect(lane?.tone).toBe("good");
        expect(lane?.csGap).toBe(30);
    });

    it("has no creep gap when only the 15 minute figure exists", () => {
        expect(laneOf({ at15: diff(0, -50) })?.csGap).toBeUndefined();
    });

    it("carries the opponent along", () => {
        expect(laneOf({ at15: diff(0), opponentKey: "64" })?.opponentKey).toBe(
            "64",
        );
    });
});

describe("gameTakeaways: deaths and ganks", () => {
    const find = <K extends Takeaway["kind"]>(
        takeaways: Takeaway[],
        kind: K,
    ) => takeaways.find((t) => t.kind === kind) as Extract<Takeaway, { kind: K }>;

    it("praises a lane without a death, stays quiet on a single one", () => {
        expect(find(gameTakeaways(analysis()), "laneDeaths")).toMatchObject({
            tone: "good",
            deaths: 0,
        });
        const one = gameTakeaways(
            analysis({ me: { deathReads: [death(300)] } }),
        );
        expect(kindsOf(one)).not.toContain("laneDeaths");
        const two = gameTakeaways(
            analysis({
                me: { deathReads: [death(300, false, true), death(500)] },
            }),
        );
        expect(find(two, "laneDeaths")).toMatchObject({
            tone: "bad",
            deaths: 2,
            ganked: 1,
        });
    });

    it("counts a death at exactly 14:00 as past the lane", () => {
        const takeaways = gameTakeaways(
            analysis({ me: { deathReads: [death(839), death(840)] } }),
        );
        expect(kindsOf(takeaways)).not.toContain("laneDeaths");
        const late = gameTakeaways(
            analysis({ me: { deathReads: [death(840), death(900)] } }),
        );
        expect(find(late, "laneDeaths")).toMatchObject({
            tone: "good",
            deaths: 0,
        });
    });

    it("compares ganks both ways, and says nothing for none", () => {
        expect(kindsOf(gameTakeaways(analysis()))).not.toContain("ganks");
        const tone = (ours: number, theirs: number) =>
            find(
                gameTakeaways(analysis({ gankKills: ours, gankedKills: theirs })),
                "ganks",
            ).tone;
        expect(tone(2, 1)).toBe("good");
        expect(tone(1, 2)).toBe("bad");
        expect(tone(1, 1)).toBe("neutral");
        expect(tone(0, 1)).toBe("bad");
    });

    it("flags dry deaths from three deaths at 60 percent", () => {
        const dry = (n: number, wet: number) =>
            gameTakeaways(
                analysis({
                    me: {
                        deathReads: [
                            ...Array.from({ length: n }, () => death(900)),
                            ...Array.from({ length: wet }, () => death(950, true)),
                        ],
                    },
                }),
            );
        expect(kindsOf(dry(2, 0))).not.toContain("dryDeaths");
        expect(kindsOf(dry(2, 1))).toContain("dryDeaths");
        expect(find(dry(3, 2), "dryDeaths")).toMatchObject({ dry: 3, deaths: 5 });
        // 2 dry of 4 is 50 %
        expect(kindsOf(dry(2, 2))).not.toContain("dryDeaths");
        expect(kindsOf(dry(1, 2))).not.toContain("dryDeaths");
    });
});

describe("gameTakeaways: where the game turned", () => {
    const swingOf = (goldDiff: number[], extra: Partial<DuoGameAnalysis> = {}) =>
        gameTakeaways(analysis({ goldDiff, ...extra })).find(
            (t) => t.kind === "swing",
        ) as Extract<Takeaway, { kind: "swing" }> | undefined;

    it("needs more than three frames", () => {
        expect(swingOf([])).toBeUndefined();
        expect(swingOf([5000])).toBeUndefined();
        expect(swingOf([5000, 0, -5000])).toBeUndefined();
        expect(swingOf([5000, 0, -5000, -9000])).toMatchObject({
            from: 0,
            to: 3,
            gold: 14000,
        });
    });

    it("needs a drop of 1500 gold, not 1499", () => {
        expect(swingOf([SWING_GOLD, 0, 0, 0])).toMatchObject({ gold: 1500 });
        expect(swingOf([SWING_GOLD - 1, 0, 0, 0])).toBeUndefined();
    });

    it("ignores a gain, and a flat game", () => {
        expect(swingOf([0, 0, 0, 5000, 5000])).toBeUndefined();
        expect(swingOf([300, 300, 300, 300, 300])).toBeUndefined();
    });

    it("takes the first stretch worth half of the worst drop, not the worst", () => {
        const d = [2000, 2000, 2000, 400, 400, 400, 400, -2000];
        expect(swingOf(d)).toMatchObject({ from: 0, to: 3, gold: 1600 });
        // A 1500 drop before a 4000 one is under half of it
        const late = [1500, 1500, 1500, 0, 0, 0, -4000, -4000, -4000];
        expect(swingOf(late)).toMatchObject({ from: 3, to: 6, gold: 4000 });
    });

    it("counts the team deaths and the objectives lost within the stretch", () => {
        const swing = swingOf([3000, 3000, 3000, 0, 0], {
            teamDeaths: [100, 180, 181, 30],
            moments: [
                { kind: "dragon", at: 100, ours: false },
                { kind: "dragon", at: 120, ours: true },
                { kind: "tower", at: 180, ours: false },
                { kind: "inhibitor", at: 181, ours: false },
                { kind: "death", at: 150, who: "me" },
            ],
        });
        expect(swing?.deaths).toBe(3);
        expect(swing?.lost).toEqual(["dragon", "tower"]);
    });
});

describe("gameTakeaways: thrown leads and comebacks", () => {
    const find = (a: DuoGameAnalysis, kind: string) =>
        gameTakeaways(a).find((t) => t.kind === kind);

    it("names a thrown lead of 2000 in a loss, not 1999", () => {
        expect(
            find(analysis({ win: false, goldDiff: [0, THROW_GOLD] }), "throw"),
        ).toMatchObject({ lead: 2000 });
        expect(
            find(analysis({ win: false, goldDiff: [0, THROW_GOLD - 1] }), "throw"),
        ).toBeUndefined();
    });

    it("names a comeback only in a win, and no throw in a win", () => {
        const win = analysis({ win: true, goldDiff: [0, -2500, 3000] });
        expect(find(win, "comeback")).toMatchObject({ deficit: 2500 });
        expect(find(win, "throw")).toBeUndefined();
        const loss = analysis({ win: false, goldDiff: [0, -2500, 3000] });
        expect(find(loss, "throw")).toMatchObject({ lead: 3000 });
        expect(find(loss, "comeback")).toBeUndefined();
    });

    it("never reports both for a game that was up and down", () => {
        const a = analysis({ win: false, goldDiff: [3000, -3000] });
        const kinds = kindsOf(gameTakeaways(a));
        expect(kinds).toContain("throw");
        expect(kinds).not.toContain("comeback");
    });

    it("reports nothing with no gold curve", () => {
        const kinds = kindsOf(gameTakeaways(analysis({ goldDiff: [] })));
        expect(kinds).not.toContain("throw");
        expect(kinds).not.toContain("comeback");
    });
});

describe("gameTakeaways: dragons", () => {
    const dragons = (ours: number, theirs: number) =>
        gameTakeaways(
            analysis({
                objectives: {
                    ...analysis().objectives,
                    dragons: { ours, theirs },
                },
            }),
        ).find((t) => t.kind === "dragons");

    it("needs a gap of two", () => {
        expect(dragons(2, 2)).toBeUndefined();
        expect(dragons(3, 2)).toBeUndefined();
        expect(dragons(3, 1)).toMatchObject({ tone: "good" });
        expect(dragons(0, 2)).toMatchObject({ tone: "bad" });
    });
});

describe("gameTakeaways: against your own average", () => {
    const base = { games: MIN_BASELINE_GAMES, csPerMinute: 8, damageShare: 0.25 };
    const versus = (
        me: Partial<PlayerRead>,
        baseline = base,
    ): Extract<Takeaway, { kind: "versus" }>[] =>
        gameTakeaways(analysis({ me }), baseline).filter(
            (t): t is Extract<Takeaway, { kind: "versus" }> => t.kind === "versus",
        );

    it("needs five games of baseline", () => {
        expect(
            versus({ csPerMinute: 12, damageShare: 0.25 }, { ...base, games: 4 }),
        ).toEqual([]);
        expect(versus({ csPerMinute: 12, damageShare: 0.25 })).toHaveLength(1);
        expect(
            gameTakeaways(analysis({ me: { csPerMinute: 12 } }), undefined).filter(
                (t) => t.kind === "versus",
            ),
        ).toEqual([]);
    });

    it("needs a gap of 15 percent either way", () => {
        expect(versus({ csPerMinute: 8 * 1.1, damageShare: 0.25 })).toEqual([]);
        expect(versus({ csPerMinute: 8 * 1.2 })[0]).toMatchObject({
            metric: "csPerMinute",
            tone: "good",
            value: 9.6,
            average: 8,
        });
        expect(versus({ csPerMinute: 8 * 0.8 })[0].tone).toBe("bad");
    });

    it("reports each metric on its own", () => {
        const both = versus({ csPerMinute: 4, damageShare: 0.5 });
        expect(both.map((t) => [t.metric, t.tone])).toEqual([
            ["csPerMinute", "bad"],
            ["damageShare", "good"],
        ]);
    });

    it("skips a metric whose average is zero instead of dividing by it", () => {
        const none = versus(
            { csPerMinute: 8, damageShare: 0.9 },
            { ...base, csPerMinute: 0, damageShare: 0 },
        );
        expect(none).toEqual([]);
        for (const t of versus({ csPerMinute: 0 })) {
            expect(Number.isFinite(t.value)).toBe(true);
        }
    });
});

describe("baselineOf", () => {
    it("is zero for no games, not NaN", () => {
        expect(baselineOf([])).toEqual({
            games: 0,
            csPerMinute: 0,
            damageShare: 0,
        });
    });

    it("is the plain mean of the games", () => {
        const b = baselineOf([
            analysis({ me: { csPerMinute: 6, damageShare: 0.2 } }),
            analysis({ me: { csPerMinute: 10, damageShare: 0.3 } }),
        ]);
        expect(b.games).toBe(2);
        expect(b.csPerMinute).toBeCloseTo(8, 10);
        expect(b.damageShare).toBeCloseTo(0.25, 10);
    });

    it("is the game itself for a single game", () => {
        const b = baselineOf([analysis({ me: { csPerMinute: 7.5 } })]);
        expect(b).toMatchObject({ games: 1, csPerMinute: 7.5 });
    });
});

describe("headlineTakeaway", () => {
    const t = (kind: Takeaway["kind"], tone: "good" | "bad" | "neutral") =>
        ({ kind, tone }) as unknown as Takeaway;

    it("is undefined for no takeaway", () => {
        expect(headlineTakeaway([], true)).toBeUndefined();
        expect(headlineTakeaway([], false)).toBeUndefined();
    });

    it("explains a win by a comeback before the lane", () => {
        const picked = headlineTakeaway(
            [t("lane", "good"), t("comeback", "good")],
            true,
        );
        expect(picked?.kind).toBe("comeback");
    });

    it("explains a loss by a thrown lead, then the turn, then the lane", () => {
        const all = [
            t("lane", "bad"),
            t("swing", "bad"),
            t("throw", "bad"),
        ];
        expect(headlineTakeaway(all, false)?.kind).toBe("throw");
        expect(headlineTakeaway(all.slice(0, 2), false)?.kind).toBe("swing");
        expect(headlineTakeaway(all.slice(0, 1), false)?.kind).toBe("lane");
    });

    it("only picks a takeaway pointing the way of the result", () => {
        const takeaways = [t("lane", "good"), t("laneDeaths", "bad")];
        expect(headlineTakeaway(takeaways, false)?.kind).toBe("laneDeaths");
        expect(headlineTakeaway(takeaways, true)?.kind).toBe("lane");
    });

    it("falls back to the first takeaway when none points the right way", () => {
        const takeaways = [t("ganks", "neutral"), t("lane", "good")];
        expect(headlineTakeaway(takeaways, false)?.kind).toBe("ganks");
        // A swing is only ever a loss, and is not in a win's order
        expect(headlineTakeaway([t("swing", "bad")], true)?.kind).toBe("swing");
    });

    it("composes with gameTakeaways on a lost lead", () => {
        const a = analysis({
            win: false,
            goldDiff: [0, 3000, 3000, 3000, -2000, -4000, -6000],
            me: { at15: diff(-500) },
        });
        expect(headlineTakeaway(gameTakeaways(a), false)?.kind).toBe("throw");
    });
});
