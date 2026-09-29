import { describe, expect, it } from "bun:test";
import { Role } from "../models/Role";
import {
    LcuGame,
    LcuParticipant,
    LcuTimeline,
    parseFocusGame,
    pendingFocusGameIds,
} from "./lcu-games";

const ME = "me-puuid";
const focus = { championKey: "266", role: Role.Top };

const participant = (
    participantId: number,
    teamId: number,
    championId: number,
    lane: string,
    role = "SOLO",
): LcuParticipant => ({
    participantId,
    teamId,
    championId,
    stats: { win: teamId === 100 },
    timeline: { lane, role },
});

/** Aatrox top against Darius, with the rest of the lobby filled in. */
function createGame(overrides: Partial<LcuGame> = {}): LcuGame {
    return {
        gameId: 1,
        gameCreation: 1_000,
        queueId: 420,
        participants: [
            participant(1, 100, 266, "TOP"),
            participant(2, 100, 64, "JUNGLE", "NONE"),
            participant(6, 200, 122, "TOP"),
            participant(7, 200, 51, "BOTTOM", "DUO_CARRY"),
            participant(8, 200, 412, "BOTTOM", "DUO_SUPPORT"),
        ],
        participantIdentities: [
            { participantId: 1, player: { puuid: ME } },
            { participantId: 6, player: { puuid: "someone" } },
        ],
        ...overrides,
    };
}

const frame = (minute: number, me: number, them: number) => ({
    timestamp: minute * 60000 + 30,
    participantFrames: {
        "1": {
            participantId: 1,
            totalGold: 5000 + me,
            xp: 6000 + me,
            minionsKilled: 110,
            jungleMinionsKilled: 4,
        },
        "6": {
            participantId: 6,
            totalGold: 5000 + them,
            xp: 6000 + them,
            minionsKilled: 100,
            jungleMinionsKilled: 0,
        },
    },
});

const timeline: LcuTimeline = {
    frames: [frame(14, 0, 0), frame(15, 500, 200), frame(16, 0, 0)],
};

describe("pendingFocusGameIds", () => {
    it("keeps the new rift games on the focus champion since the focus began", () => {
        const history = [
            createGame({ gameId: 1 }),
            // Before the focus
            createGame({ gameId: 2, gameCreation: 10 }),
            // ARAM
            createGame({ gameId: 3, queueId: 450 }),
            // Already logged
            createGame({ gameId: 4 }),
            // Another champion
            createGame({
                gameId: 5,
                participants: [participant(1, 100, 64, "JUNGLE")],
            }),
        ];

        expect(
            pendingFocusGameIds(history, ME, focus, 500, new Set([4])),
        ).toEqual([1]);
    });
});

describe("parseFocusGame", () => {
    it("finds the lane opponent and the lead at 15 minutes", () => {
        const parsed = parseFocusGame(createGame(), timeline, ME, focus)!;

        expect(parsed.opponentKey).toBe("122");
        expect(parsed.win).toBe(true);
        // 500 - 200 gold and XP; 114 - 100 creeps, jungle ones included
        expect(parsed.at15).toEqual({ gold: 300, xp: 300, cs: 14 });
    });

    it("still counts a game without a timeline, just without lane data", () => {
        const parsed = parseFocusGame(createGame(), undefined, ME, focus)!;

        expect(parsed.opponentKey).toBe("122");
        expect(parsed.at15).toBeUndefined();
    });

    it("ignores the focus champion played in another role", () => {
        const game = createGame({
            participants: [
                participant(1, 100, 266, "JUNGLE", "NONE"),
                participant(6, 200, 122, "TOP"),
            ],
        });

        expect(parseFocusGame(game, timeline, ME, focus)).toBeUndefined();
    });

    it("counts a game whose position the client did not record", () => {
        const game = createGame({
            participants: [
                participant(1, 100, 266, "NONE", "NONE"),
                participant(6, 200, 122, "TOP"),
            ],
        });

        const parsed = parseFocusGame(game, timeline, ME, focus)!;
        expect(parsed.opponentKey).toBe("122");
    });

    it("names no opponent when the client put two enemies in the lane", () => {
        const game = createGame();
        game.participants!.push(participant(9, 200, 86, "TOP"));

        const parsed = parseFocusGame(game, timeline, ME, focus)!;
        expect(parsed.opponentKey).toBeUndefined();
        expect(parsed.at15).toBeUndefined();
    });

    it("tells the bottom lane's carry from its support", () => {
        const game = createGame({
            participants: [
                participant(1, 100, 266, "BOTTOM", "DUO_SUPPORT"),
                participant(7, 200, 51, "BOTTOM", "DUO_CARRY"),
                participant(8, 200, 412, "BOTTOM", "DUO_SUPPORT"),
            ],
        });

        const parsed = parseFocusGame(game, undefined, ME, {
            championKey: "266",
            role: Role.Support,
        })!;
        expect(parsed.opponentKey).toBe("412");
    });
});
