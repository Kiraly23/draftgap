import { describe, expect, it } from "bun:test";
import { Role } from "../models/Role";
import {
    MIN_GAME_SECONDS,
    LcuGame,
    assignPositions,
    awaitsTimeline,
    findMe,
    parseFocusGame,
    pendingFocusGameIds,
    reparseFocusGame,
} from "./lcu-games";
import { FOCUS_GAME_VERSION, FocusGame } from "./mastery";
import { championOf, kill, puuidOf, rift } from "./lcu-fixtures.test-util";

const ADC_FOCUS = { championKey: String(championOf(4)), role: Role.Bottom };

describe("assignPositions from the map", () => {
    it("gives every team each role exactly once", () => {
        const { game, timeline } = rift();
        const positions = assignPositions(game, timeline);
        for (const team of [[1, 2, 3, 4, 5], [6, 7, 8, 9, 10]]) {
            expect(team.map((id) => positions.get(id))).toEqual([
                Role.Top,
                Role.Jungle,
                Role.Middle,
                Role.Bottom,
                Role.Support,
            ]);
        }
    });

    it("tells the ADC from the support by creeps whatever the side order", () => {
        // The support farms more than the ADC: the roles swap
        const { game, timeline } = rift({
            stats: (id, minute) =>
                id === 5
                    ? { minionsKilled: minute * 10 }
                    : id === 4
                      ? { minionsKilled: 1 }
                      : {},
        });
        const positions = assignPositions(game, timeline);
        expect(positions.get(5)).toBe(Role.Bottom);
        expect(positions.get(4)).toBe(Role.Support);
    });

    it("gives the carry to the player ahead on the diagonal on equal creeps", () => {
        const { game, timeline } = rift({
            stats: () => ({ minionsKilled: 50 }),
        });
        const positions = assignPositions(game, timeline);
        // Player 5 walks higher on the diagonal than player 4: first in line
        expect(positions.get(5)).toBe(Role.Bottom);
        expect(positions.get(4)).toBe(Role.Support);
    });

    it("falls back to the labels when no frame lies within minutes 2 to 10", () => {
        const { game, timeline } = rift({ minutes: 1 });
        game.participants![3].timeline = { lane: "BOTTOM", role: "DUO_CARRY" };
        const positions = assignPositions(game, timeline);
        expect(positions.get(4)).toBe(Role.Bottom);
        expect(positions.get(1)).toBeUndefined();
        // Smite still marks the jungler
        expect(positions.get(2)).toBe(Role.Jungle);
    });

    it("uses the last early frame when there is none at minute 10", () => {
        const { game, timeline } = rift({ minutes: 20 });
        timeline.frames = timeline.frames!.filter(
            (f) => f.timestamp! < 9 * 60000 || f.timestamp! > 11 * 60000,
        );
        const positions = assignPositions(game, timeline);
        expect(positions.get(4)).toBe(Role.Bottom);
        expect(positions.size).toBe(10);
    });

    it("falls back to the labels when a team does not have five players", () => {
        const { game, timeline } = rift();
        game.participants = game.participants!.slice(0, 9);
        game.participants[3].timeline = { lane: "MIDDLE" };
        const positions = assignPositions(game, timeline);
        expect(positions.get(4)).toBe(Role.Middle);
        expect(positions.size).toBe(1 + 2);
    });

    it("picks the jungler by camps when two players or none took Smite", () => {
        const none = rift();
        for (const p of none.game.participants!) p.spell1Id = 4;
        expect(assignPositions(none.game, none.timeline).get(2)).toBe(
            Role.Jungle,
        );

        const twice = rift();
        twice.game.participants![2].spell1Id = 11;
        expect(assignPositions(twice.game, twice.timeline).get(2)).toBe(
            Role.Jungle,
        );
        expect(assignPositions(twice.game, twice.timeline).get(3)).toBe(
            Role.Middle,
        );
    });

    it("reads players without a position as side 0 instead of failing", () => {
        const { game, timeline } = rift({ noPositions: true });
        const positions = assignPositions(game, timeline);
        expect(positions.size).toBe(10);
        expect(positions.get(2)).toBe(Role.Jungle);
    });

    it("ignores a frame without a timestamp", () => {
        const { game, timeline } = rift({ minutes: 1 });
        timeline.frames!.push({
            participantFrames: timeline.frames![1].participantFrames,
        });
        expect(() => assignPositions(game, timeline)).not.toThrow();
    });
});

describe("assignPositions from the labels", () => {
    const labelled = (lane?: string, role?: string, smite = false): LcuGame => ({
        participants: [
            {
                participantId: 1,
                teamId: 100,
                spell1Id: smite ? 11 : 4,
                timeline: { lane, role },
            },
        ],
    });

    it("reads each lane and its aliases", () => {
        const read = (lane?: string, role?: string) =>
            assignPositions(labelled(lane, role), undefined).get(1);
        expect(read("TOP")).toBe(Role.Top);
        expect(read("JUNGLE")).toBe(Role.Top);
        expect(read("MIDDLE")).toBe(Role.Middle);
        expect(read("MID")).toBe(Role.Middle);
        expect(read("BOTTOM", "DUO_CARRY")).toBe(Role.Bottom);
        expect(read("BOT", "CARRY")).toBe(Role.Bottom);
        expect(read("BOTTOM", "DUO_SUPPORT")).toBe(Role.Support);
        expect(read("BOT", "SUPPORT")).toBe(Role.Support);
    });

    it("leaves a bottom player without a usable role, and unknown lanes, unplaced", () => {
        const read = (lane?: string, role?: string) =>
            assignPositions(labelled(lane, role), undefined).has(1);
        expect(read("BOTTOM", "DUO")).toBe(false);
        expect(read("BOTTOM", "NONE")).toBe(false);
        expect(read("BOTTOM")).toBe(false);
        expect(read("NONE")).toBe(false);
        expect(read(undefined)).toBe(false);
    });

    it("lets Smite override whatever the label says", () => {
        expect(
            assignPositions(labelled("BOTTOM", "DUO_CARRY", true), undefined).get(
                1,
            ),
        ).toBe(Role.Jungle);
    });

    it("skips a participant without an id and copes with no participants", () => {
        const game: LcuGame = { participants: [{ timeline: { lane: "TOP" } }] };
        expect(assignPositions(game, undefined).size).toBe(0);
        expect(assignPositions({}, undefined).size).toBe(0);
        expect(assignPositions({}, { frames: [] }).size).toBe(0);
    });
});

describe("findMe", () => {
    it("finds the participant of a puuid", () => {
        const { game } = rift();
        expect(findMe(game, puuidOf(4))?.participantId).toBe(4);
    });

    it("is undefined for a stranger, or an identity without a participant", () => {
        const { game } = rift();
        expect(findMe(game, "nobody")).toBeUndefined();
        expect(findMe({}, "p1")).toBeUndefined();
        expect(
            findMe(
                { participantIdentities: [{ player: { puuid: "x" } }] },
                "x",
            ),
        ).toBeUndefined();
        expect(
            findMe(
                {
                    participantIdentities: [
                        { participantId: 9, player: { puuid: "x" } },
                    ],
                    participants: [{ participantId: 1 }],
                },
                "x",
            ),
        ).toBeUndefined();
    });
});

describe("pendingFocusGameIds", () => {
    const history = (over: Partial<LcuGame>): LcuGame => ({
        ...rift().game,
        ...over,
    });
    const pending = (games: LcuGame[], known = new Set<number>(), since = 0) =>
        pendingFocusGameIds(games, puuidOf(4), ADC_FOCUS, since, known);

    it("keeps a game of the focus champion, and nothing else", () => {
        expect(pending([history({ gameId: 7 })])).toEqual([7]);
        expect(pending([])).toEqual([]);
        expect(
            pendingFocusGameIds(
                [history({ gameId: 7 })],
                puuidOf(3),
                ADC_FOCUS,
                0,
                new Set(),
            ),
        ).toEqual([]);
    });

    it("applies the start date, known games and the queue", () => {
        expect(pending([history({ gameId: 1, gameCreation: 99 })], new Set(), 100))
            .toEqual([]);
        expect(
            pending([history({ gameId: 1, gameCreation: 100 })], new Set(), 100),
        ).toEqual([1]);
        expect(pending([history({ gameId: 1 })], new Set([1]))).toEqual([]);
        // ARAM, Flex's neighbours and a missing queue are not the lane
        expect(pending([history({ gameId: 1, queueId: 450 })])).toEqual([]);
        expect(pending([history({ gameId: 1, queueId: undefined })])).toEqual([]);
        expect(pending([history({ gameId: 1, queueId: 440 })])).toEqual([1]);
    });

    it("drops remakes at the threshold and keeps a game without a duration", () => {
        expect(
            pending([history({ gameId: 1, gameDuration: MIN_GAME_SECONDS - 1 })]),
        ).toEqual([]);
        expect(
            pending([history({ gameId: 1, gameDuration: MIN_GAME_SECONDS })]),
        ).toEqual([1]);
        expect(pending([history({ gameId: 1, gameDuration: undefined })])).toEqual(
            [1],
        );
    });

    it("skips a game without an id", () => {
        expect(pending([history({ gameId: undefined })])).toEqual([]);
    });
});

describe("parseFocusGame", () => {
    it("reads the lane of an ADC against the opposing ADC", () => {
        const { game, timeline } = rift({
            stats: (id, minute) =>
                minute === 15 && id === 4
                    ? { totalGold: 7000, xp: 7000, minionsKilled: 130 }
                    : minute === 15 && id === 9
                      ? { totalGold: 6000, xp: 7400, minionsKilled: 110 }
                      : {},
        });
        const parsed = parseFocusGame(game, timeline, puuidOf(4), ADC_FOCUS)!;
        expect(parsed.opponentKey).toBe(String(championOf(9)));
        expect(parsed.laneMateKey).toBe(String(championOf(10)));
        expect(parsed.partnerKey).toBe(String(championOf(5)));
        expect(parsed.at15).toEqual({ gold: 1000, xp: -400, cs: 20 });
        expect(parsed.version).toBe(FOCUS_GAME_VERSION);
        expect(parsed.win).toBe(true);
    });

    it("is undefined for a stranger, another champion or another role", () => {
        const { game, timeline } = rift();
        expect(parseFocusGame(game, timeline, "nobody", ADC_FOCUS)).toBeUndefined();
        expect(
            parseFocusGame(game, timeline, puuidOf(3), ADC_FOCUS),
        ).toBeUndefined();
        // The champion matches but the map says it was played in the middle
        expect(
            parseFocusGame(game, timeline, puuidOf(4), {
                championKey: String(championOf(4)),
                role: Role.Middle,
            }),
        ).toBeUndefined();
    });

    it("is undefined for a participant without an id", () => {
        const { game, timeline } = rift({
            patch: (id, p) => (id === 4 ? { ...p, participantId: undefined } : p),
        });
        game.participantIdentities![3].participantId = undefined;
        expect(
            parseFocusGame(game, timeline, puuidOf(4), ADC_FOCUS),
        ).toBeUndefined();
    });

    it("counts a game whose position cannot be told, without an opponent", () => {
        const { game } = rift();
        const parsed = parseFocusGame(game, undefined, puuidOf(4), ADC_FOCUS)!;
        expect(parsed).toBeDefined();
        expect(parsed.opponentKey).toBeUndefined();
        expect(parsed.laneMateKey).toBeUndefined();
        expect(parsed.partnerKey).toBeUndefined();
        expect(parsed.at15).toBeUndefined();
        expect(parsed.early).toBeUndefined();
    });

    it("does not guess an opponent when two enemies hold the same label", () => {
        const { game } = rift();
        const label = (id: number) =>
            (game.participants![id - 1].timeline = {
                lane: "BOTTOM",
                role: "DUO_CARRY",
            });
        label(4);
        label(9);
        label(10);
        const parsed = parseFocusGame(game, undefined, puuidOf(4), ADC_FOCUS)!;
        expect(parsed.opponentKey).toBeUndefined();
    });

    it("has no lead at 15 when the game ended before, but keeps the early lane", () => {
        const { game, timeline } = rift({
            minutes: 12,
            events: [kill(300, 9, 4)],
        });
        const parsed = parseFocusGame(game, timeline, puuidOf(4), ADC_FOCUS)!;
        expect(parsed.at15).toBeUndefined();
        expect(parsed.early).toEqual({ deaths: 1, takedowns: 0 });
    });

    it("has no lead at 15 when a frame is missing for the opponent", () => {
        const { game, timeline } = rift();
        const frame = timeline.frames!.find((f) => f.timestamp === 15 * 60000)!;
        delete frame.participantFrames!["9"];
        const parsed = parseFocusGame(game, timeline, puuidOf(4), ADC_FOCUS)!;
        expect(parsed.opponentKey).toBe(String(championOf(9)));
        expect(parsed.at15).toBeUndefined();
    });

    it("treats missing numbers in a frame as zero", () => {
        const { game, timeline } = rift();
        const frame = timeline.frames!.find((f) => f.timestamp === 15 * 60000)!;
        frame.participantFrames!["4"] = { participantId: 4 };
        frame.participantFrames!["9"] = { participantId: 9 };
        const parsed = parseFocusGame(game, timeline, puuidOf(4), ADC_FOCUS)!;
        expect(parsed.at15).toEqual({ gold: 0, xp: 0, cs: 0 });
    });

    it("counts deaths and takedowns strictly before 15 minutes", () => {
        const { game, timeline } = rift({
            events: [
                kill(899, 9, 4),
                // At exactly 15:00 it is no longer the early lane
                kill(900, 9, 4),
                kill(120, 4, 9),
                kill(240, 1, 6, [4]),
                // A kill by someone else does not count for me
                kill(300, 1, 6, [2]),
                { type: "BUILDING_KILL", timestamp: 100_000, killerId: 4 },
            ],
        });
        const parsed = parseFocusGame(game, timeline, puuidOf(4), ADC_FOCUS)!;
        expect(parsed.early).toEqual({ deaths: 1, takedowns: 2 });
    });

    it("has no early lane for a timeline without frames", () => {
        const { game } = rift();
        expect(
            parseFocusGame(game, { frames: [] }, puuidOf(4), ADC_FOCUS)?.early,
        ).toBeUndefined();
        expect(
            parseFocusGame(game, {}, puuidOf(4), ADC_FOCUS)?.early,
        ).toBeUndefined();
    });

    it("defaults a game without a creation date, a result or stats", () => {
        const { game, timeline } = rift({
            patch: (id, p) => (id === 4 ? { ...p, stats: undefined } : p),
        });
        game.gameCreation = undefined;
        const parsed = parseFocusGame(game, timeline, puuidOf(4), ADC_FOCUS)!;
        expect(parsed.playedAt).toBe(0);
        expect(parsed.win).toBe(false);
    });
});

describe("reparseFocusGame", () => {
    const previous = (over: Partial<FocusGame> = {}): FocusGame => ({
        gameId: 1,
        championKey: ADC_FOCUS.championKey,
        role: Role.Bottom,
        playedAt: 1,
        win: true,
        opponentKey: String(championOf(9)),
        version: 1,
        ...over,
    });

    it("reads a logged game again and fills the new fields", () => {
        const { game, timeline } = rift({ events: [kill(100, 9, 4)] });
        const parsed = reparseFocusGame(previous(), game, timeline)!;
        expect(parsed.early).toEqual({ deaths: 1, takedowns: 0 });
        expect(parsed.version).toBe(FOCUS_GAME_VERSION);
    });

    it("is undefined when the champion is not in the game", () => {
        const { game, timeline } = rift();
        expect(
            reparseFocusGame(previous({ championKey: "999" }), game, timeline),
        ).toBeUndefined();
        expect(reparseFocusGame(previous(), {}, undefined)).toBeUndefined();
    });

    it("tells the two sides of a mirror pick apart by the result", () => {
        // Both teams have the champion of player 4: the winner is the blue one
        const { game, timeline } = rift({
            patch: (id, p) => (id === 9 ? { ...p, championId: championOf(4) } : p),
        });
        const won = reparseFocusGame(
            previous({ win: true, opponentKey: String(championOf(4)) }),
            game,
            timeline,
        );
        expect(won?.win).toBe(true);
        const lost = reparseFocusGame(
            previous({ win: false, opponentKey: String(championOf(4)) }),
            game,
            timeline,
        );
        expect(lost?.win).toBe(false);
    });

    it("is undefined when two copies cannot be told by the result", () => {
        const { game, timeline } = rift({
            blueWins: true,
            patch: (id, p) => (id === 9 ? { ...p, championId: championOf(4) } : p),
        });
        // Neither copy matches a previous result that is a loss and a win at once
        for (const p of game.participants!) {
            if (p.championId === championOf(4)) p.stats!.win = true;
        }
        expect(
            reparseFocusGame(previous({ win: false }), game, timeline),
        ).toBeUndefined();
    });

    it("refuses a game whose opponent no longer reads the same", () => {
        const { game, timeline } = rift();
        expect(
            reparseFocusGame(previous({ opponentKey: "123" }), game, timeline),
        ).toBeUndefined();
    });

    it("trusts a read that agrees there is no opponent", () => {
        const { game } = rift();
        const parsed = reparseFocusGame(
            previous({ opponentKey: undefined }),
            game,
            undefined,
        );
        expect(parsed).toBeDefined();
        expect(parsed?.opponentKey).toBeUndefined();
    });
});

describe("awaitsTimeline", () => {
    const game: LcuGame = { gameCreation: 1_000_000, gameDuration: 1800 };
    const end = 1_000_000 + 1800_000;

    it("waits ten minutes after the end, and only without a timeline", () => {
        expect(awaitsTimeline(game, undefined, end + 5_000)).toBe(true);
        expect(awaitsTimeline(game, { frames: [] }, end + 5_000)).toBe(false);
        expect(awaitsTimeline(game, undefined, end + 11 * 60_000)).toBe(false);
        expect(awaitsTimeline({}, undefined, end)).toBe(false);
    });
});
