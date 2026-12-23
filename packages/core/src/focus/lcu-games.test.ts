import { describe, expect, it } from "bun:test";
import { Role } from "../models/Role";
import {
    assignPositions,
    certainRole,
    LcuGame,
    LcuParticipant,
    LcuTimeline,
    parseFocusGame,
    pendingFocusGameIds,
    reparseFocusGame,
} from "./lcu-games";
import { FOCUS_GAME_VERSION } from "./mastery";

const ME = "me-puuid";
const SMITE = 11;
const focus = { championKey: "266", role: Role.Top };

/** Where each position spends the early game, on a map where x = y is mid. */
const SPOT: Record<Role, { x: number; y: number }> = {
    [Role.Top]: { x: 1800, y: 9500 },
    [Role.Jungle]: { x: 5000, y: 5500 },
    [Role.Middle]: { x: 7000, y: 7200 },
    [Role.Bottom]: { x: 11000, y: 1600 },
    [Role.Support]: { x: 10500, y: 1800 },
};

/** Creeps at 10 minutes by position; the support takes almost none. */
const CREEPS: Record<Role, number> = {
    [Role.Top]: 75,
    [Role.Jungle]: 4,
    [Role.Middle]: 80,
    [Role.Bottom]: 82,
    [Role.Support]: 8,
};

type Seat = {
    id: number;
    team: 100 | 200;
    champion: number;
    role: Role;
    /** What the client claims, which need not match. */
    label: [string, string];
};

/**
 * Aatrox top against Darius. The labels are those the client really sends:
 * both top laners called "JUNGLE", the bottom lanes "CARRY" and "SUPPORT".
 */
const SEATS: Seat[] = [
    { id: 1, team: 100, champion: 266, role: Role.Top, label: ["JUNGLE", "NONE"] },
    { id: 2, team: 100, champion: 64, role: Role.Jungle, label: ["JUNGLE", "NONE"] },
    { id: 3, team: 100, champion: 103, role: Role.Middle, label: ["MIDDLE", "SOLO"] },
    { id: 4, team: 100, champion: 22, role: Role.Bottom, label: ["BOTTOM", "CARRY"] },
    { id: 5, team: 100, champion: 412, role: Role.Support, label: ["BOTTOM", "SUPPORT"] },
    { id: 6, team: 200, champion: 122, role: Role.Top, label: ["JUNGLE", "NONE"] },
    { id: 7, team: 200, champion: 254, role: Role.Jungle, label: ["JUNGLE", "NONE"] },
    // The client also swaps lanes: this mid laner is labelled support
    { id: 8, team: 200, champion: 134, role: Role.Middle, label: ["NONE", "SUPPORT"] },
    { id: 9, team: 200, champion: 51, role: Role.Bottom, label: ["BOTTOM", "SOLO"] },
    { id: 10, team: 200, champion: 89, role: Role.Support, label: ["MIDDLE", "SUPPORT"] },
];

function participant(seat: Seat): LcuParticipant {
    return {
        participantId: seat.id,
        teamId: seat.team,
        championId: seat.champion,
        spell1Id: seat.role === Role.Jungle ? SMITE : 4,
        spell2Id: 14,
        stats: { win: seat.team === 100 },
        timeline: { lane: seat.label[0], role: seat.label[1] },
    };
}

function createGame(seats = SEATS, overrides: Partial<LcuGame> = {}): LcuGame {
    return {
        gameId: 1,
        gameCreation: 1_000,
        gameDuration: 1700,
        queueId: 420,
        participants: seats.map(participant),
        participantIdentities: seats.map((seat) => ({
            participantId: seat.id,
            player: { puuid: seat.id === 1 ? ME : `player-${seat.id}` },
        })),
        ...overrides,
    };
}

/**
 * A minute-by-minute timeline in which everyone stays in their spot, and the
 * focus player leads their opponent by `lead` gold and XP at 15.
 */
function createTimeline(seats = SEATS, lead = 300): LcuTimeline {
    return {
        frames: Array.from({ length: 17 }, (_, minute) => ({
            timestamp: minute * 60000 + 40,
            participantFrames: Object.fromEntries(
                seats.map((seat) => {
                    const ahead = seat.id === 1 && minute === 15 ? lead : 0;
                    const scale = minute / 10;
                    return [
                        String(seat.id),
                        {
                            participantId: seat.id,
                            position: SPOT[seat.role],
                            minionsKilled: Math.round(CREEPS[seat.role] * scale),
                            jungleMinionsKilled:
                                seat.role === Role.Jungle
                                    ? Math.round(60 * scale)
                                    : 0,
                            totalGold: 500 + minute * 300 + ahead,
                            xp: minute * 400 + ahead,
                        },
                    ];
                }),
            ),
        })),
    };
}

describe("assignPositions", () => {
    it("reads the positions off the map when the labels lie", () => {
        const positions = assignPositions(createGame(), createTimeline());

        for (const seat of SEATS) {
            expect(positions.get(seat.id)).toBe(seat.role);
        }
    });

    it("gives the jungle to whoever took Smite", () => {
        // Even with the jungler wandering into the top lane early on
        const seats = SEATS.map((seat) => seat);
        const timeline = createTimeline(seats);
        for (const frame of timeline.frames!) {
            frame.participantFrames!["2"].position = SPOT[Role.Top];
        }

        expect(assignPositions(createGame(), timeline).get(2)).toBe(
            Role.Jungle,
        );
    });

    it("tells the bottom lane's carry from its support by their creeps", () => {
        const positions = assignPositions(createGame(), createTimeline());

        expect(positions.get(4)).toBe(Role.Bottom);
        expect(positions.get(5)).toBe(Role.Support);
    });

    it("falls back on the labels, corrected, without a timeline", () => {
        const positions = assignPositions(createGame(), undefined);

        // "JUNGLE" without Smite is how the client labels the top laner
        expect(positions.get(1)).toBe(Role.Top);
        expect(positions.get(2)).toBe(Role.Jungle);
        expect(positions.get(4)).toBe(Role.Bottom);
        expect(positions.get(5)).toBe(Role.Support);
        // An unusable label stays unknown rather than guessed
        expect(positions.has(8)).toBe(false);
    });
});

describe("pendingFocusGameIds", () => {
    it("keeps the new rift games on the focus champion since the focus began", () => {
        const history = [
            createGame(SEATS, { gameId: 1 }),
            // Before the focus
            createGame(SEATS, { gameId: 2, gameCreation: 10 }),
            // ARAM
            createGame(SEATS, { gameId: 3, queueId: 450 }),
            // Already logged
            createGame(SEATS, { gameId: 4 }),
            // A remake
            createGame(SEATS, { gameId: 5, gameDuration: 200 }),
        ];

        expect(
            pendingFocusGameIds(history, ME, focus, 500, new Set([4])),
        ).toEqual([1]);
    });

    it("reads the summary the client sends, which only has your own row", () => {
        const summary = createGame([SEATS[0]], { gameId: 9 });

        expect(pendingFocusGameIds([summary], ME, focus, 0, new Set())).toEqual(
            [9],
        );
    });
});

describe("parseFocusGame", () => {
    it("finds the lane opponent and the lead at 15 minutes", () => {
        const parsed = parseFocusGame(
            createGame(),
            createTimeline(SEATS, 300),
            ME,
            focus,
        )!;

        expect(parsed.opponentKey).toBe("122");
        expect(parsed.win).toBe(true);
        expect(parsed.at15).toEqual({ gold: 300, xp: 300, cs: 0 });
    });

    it("counts the game despite the client calling it jungle", () => {
        const parsed = parseFocusGame(createGame(), createTimeline(), ME, focus);

        expect(parsed).toBeDefined();
    });

    it("ignores the focus champion played in another role", () => {
        // Aatrox swapped into the mid lane
        const seats = SEATS.map((seat) =>
            seat.id === 1
                ? { ...seat, role: Role.Middle }
                : seat.id === 3
                  ? { ...seat, role: Role.Top }
                  : seat,
        );

        expect(
            parseFocusGame(createGame(seats), createTimeline(seats), ME, focus),
        ).toBeUndefined();
    });

    it("still counts a game without a timeline, read from the labels", () => {
        const parsed = parseFocusGame(createGame(), undefined, ME, focus)!;

        expect(parsed.opponentKey).toBe("122");
        expect(parsed.at15).toBeUndefined();
    });
});

/** Kills put into the timeline's frame of their minute. */
function withKills(
    timeline: LcuTimeline,
    kills: {
        minute: number;
        killer: number;
        victim: number;
        assists?: number[];
    }[],
): LcuTimeline {
    return {
        frames: timeline.frames!.map((frame, minute) => ({
            ...frame,
            events: kills
                .filter((k) => k.minute === minute)
                .map((k) => ({
                    type: "CHAMPION_KILL",
                    timestamp: k.minute * 60000 + 20000,
                    killerId: k.killer,
                    victimId: k.victim,
                    assistingParticipantIds: k.assists ?? [],
                })),
        })),
    };
}

describe("parseFocusGame early lane", () => {
    it("counts deaths and takedowns before 15 minutes only", () => {
        const timeline = withKills(createTimeline(), [
            { minute: 3, killer: 6, victim: 1 },
            { minute: 7, killer: 1, victim: 6 },
            { minute: 9, killer: 2, victim: 7, assists: [1] },
            { minute: 12, killer: 7, victim: 1, assists: [6] },
            // After 15: not the lane any more
            { minute: 16, killer: 6, victim: 1 },
        ]);

        const parsed = parseFocusGame(createGame(), timeline, ME, focus)!;

        expect(parsed.early).toEqual({ deaths: 2, takedowns: 2 });
        expect(parsed.version).toBe(FOCUS_GAME_VERSION);
    });

    it("leaves it out without a timeline", () => {
        const parsed = parseFocusGame(createGame(), undefined, ME, focus)!;

        expect(parsed.early).toBeUndefined();
    });
});

describe("reparseFocusGame", () => {
    const timeline = withKills(createTimeline(), [
        { minute: 5, killer: 6, victim: 1 },
    ]);
    const previous = {
        gameId: 1,
        championKey: "266",
        role: Role.Top,
        playedAt: 1_000,
        win: true,
        opponentKey: "122",
        at15: { gold: 300, xp: 300, cs: 0 },
    };

    it("reads an old game again on another account", () => {
        // The account logged in now played none of these seats
        const game = createGame(SEATS, {
            participantIdentities: SEATS.map((seat) => ({
                participantId: seat.id,
                player: { puuid: `player-${seat.id}` },
            })),
        });

        const parsed = reparseFocusGame(previous, game, timeline)!;

        expect(parsed.early).toEqual({ deaths: 1, takedowns: 0 });
        expect(parsed.opponentKey).toBe("122");
        expect(parsed.version).toBe(FOCUS_GAME_VERSION);
    });

    it("tells the two sides of a blind-pick mirror apart by the result", () => {
        // The enemy top laner is Aatrox too, and lost
        const seats = SEATS.map((seat) =>
            seat.id === 6 ? { ...seat, champion: 266 } : seat,
        );

        const parsed = reparseFocusGame(
            { ...previous, opponentKey: "266" },
            createGame(seats),
            withKills(createTimeline(seats), [
                { minute: 5, killer: 6, victim: 1 },
            ]),
        )!;

        expect(parsed.early).toEqual({ deaths: 1, takedowns: 0 });
    });

    it("gives up on a game that no longer reads as the same lane", () => {
        expect(
            reparseFocusGame(
                { ...previous, opponentKey: "999" },
                createGame(),
                timeline,
            ),
        ).toBeUndefined();
    });
    it("keeps the lane read before when the client gives no timeline", () => {
        const early = { deaths: 2, takedowns: 1 };

        const parsed = reparseFocusGame(
            { ...previous, early },
            createGame(),
            undefined,
        )!;

        expect(parsed.opponentKey).toBe("122");
        expect(parsed.at15).toEqual(previous.at15);
        expect(parsed.early).toEqual(early);
    });
});

describe("parseFocusGame in the bottom lane", () => {
    it("records the enemy support and your own next to the enemy ADC", () => {
        // You are the ADC this time: participant 4, champion 22
        const game = createGame(SEATS, {
            participantIdentities: SEATS.map((seat) => ({
                participantId: seat.id,
                player: { puuid: seat.id === 4 ? ME : `player-${seat.id}` },
            })),
        });

        const parsed = parseFocusGame(game, createTimeline(), ME, {
            championKey: "22",
            role: Role.Bottom,
        })!;

        expect(parsed.opponentKey).toBe("51");
        expect(parsed.laneMateKey).toBe("89");
        expect(parsed.partnerKey).toBe("412");
    });

    it("leaves the pair empty for a solo lane", () => {
        const parsed = parseFocusGame(createGame(), createTimeline(), ME, focus)!;

        expect(parsed.laneMateKey).toBeUndefined();
        expect(parsed.partnerKey).toBeUndefined();
    });
});

describe("certainRole", () => {
    const roles = (game: LcuGame, timeline?: LcuTimeline) =>
        SEATS.map((seat) => certainRole(game, timeline, seat.id));
    const only = (role: Role) => SEATS.map((s) => (s.role === role ? role : undefined));
    /** The timeline with each player's frames changed. */
    const altered = (
        change: (frame: any, minute: number, id: number) => object | undefined,
    ): LcuTimeline => ({
        frames: createTimeline().frames!.map((f, minute) => ({
            ...f,
            participantFrames: Object.fromEntries(
                Object.entries(f.participantFrames!).flatMap(([id, frame]) => {
                    const next = change(frame, minute, Number(id));
                    return next ? [[id, next]] : [];
                }),
            ),
        })),
    });

    it("reads the ten roles from the map, against the client's labels", () => {
        expect(roles(createGame(), createTimeline())).toEqual(SEATS.map((s) => s.role));
    });

    it("only knows the jungler without a usable timeline", () => {
        for (const timeline of [
            undefined,
            {},
            { frames: [] },
            // A game cut before the second minute
            { frames: createTimeline().frames!.slice(0, 2) },
            // Frames that say nothing of the players
            { frames: createTimeline().frames!.map(({ timestamp }) => ({ timestamp })) },
            altered((f) => ({ ...f, position: undefined })),
            altered((f) => ({ ...f, position: { x: 5000 } })),
        ])
            expect(roles(createGame(), timeline)).toEqual(only(Role.Jungle));
    });

    it("says nothing of a team with a hole in it", () => {
        const holed = altered((f, _, id) => (id === 3 ? { ...f, position: undefined } : f));
        expect(roles(createGame(), holed).slice(0, 5))
            .toEqual([undefined, Role.Jungle, undefined, undefined, undefined]);
        // The other team is all there
        expect(roles(createGame(), holed).slice(5)).toEqual(SEATS.slice(5).map((s) => s.role));
        const brief = altered((f, minute) => (minute > 3 ? undefined : f));
        expect(roles(createGame(), brief)).toEqual(only(Role.Jungle));
    });

    it("does not tell apart two players the map does not", () => {
        const swapping = altered((f, _, id) =>
            id === 1 || id === 3 ? { ...f, position: { x: 4000, y: 7000 } } : f);
        expect(roles(createGame(), swapping).slice(0, 5))
            .toEqual([undefined, Role.Jungle, undefined, Role.Bottom, Role.Support]);
        const sharing = altered((f) => ({ ...f, minionsKilled: 40 }));
        expect(roles(createGame(), sharing).slice(0, 5))
            .toEqual([Role.Top, Role.Jungle, Role.Middle, undefined, undefined]);
    });

    it("trusts Smite only when one player of the team has it", () => {
        const two = createGame();
        two.participants![0].spell1Id = SMITE;
        expect(roles(two, createTimeline()).slice(0, 5)).toEqual(Array(5).fill(undefined));
    });
});
