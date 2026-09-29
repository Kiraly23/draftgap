import { Role } from "../models/Role";
import { FocusChampion } from "./focus-analysis";
import { FocusGame, LaneLead } from "./mastery";

/**
 * The slice of the client's match history the focus needs. The client serves
 * Riot's older match format: `timeline.lane` and `timeline.role` rather than a
 * team position. Everything is optional because the client omits fields freely.
 */
export type LcuParticipant = {
    participantId?: number;
    teamId?: number;
    championId?: number;
    stats?: { win?: boolean };
    timeline?: { lane?: string; role?: string };
};

export type LcuGame = {
    gameId?: number;
    gameCreation?: number;
    queueId?: number;
    participants?: LcuParticipant[];
    participantIdentities?: {
        participantId?: number;
        player?: { puuid?: string };
    }[];
};

export type LcuTimeline = {
    frames?: {
        timestamp?: number;
        participantFrames?: Record<
            string,
            {
                participantId?: number;
                totalGold?: number;
                xp?: number;
                minionsKilled?: number;
                jungleMinionsKilled?: number;
            }
        >;
    }[];
};

/**
 * Summoner's Rift queues where a lane means something: normal draft, ranked
 * solo, blind, ranked flex, swiftplay and quickplay. ARAM and the modes are
 * exactly the games that inflate Riot's mastery without teaching the lane.
 */
const RIFT_QUEUES = new Set([400, 420, 430, 440, 480, 490]);

function roleOf(participant: LcuParticipant): Role | undefined {
    const lane = participant.timeline?.lane;
    const role = participant.timeline?.role;
    switch (lane) {
        case "TOP":
            return Role.Top;
        case "JUNGLE":
            return Role.Jungle;
        case "MIDDLE":
        case "MID":
            return Role.Middle;
        case "BOTTOM":
        case "BOT":
            if (role === "DUO_CARRY") return Role.Bottom;
            if (role === "DUO_SUPPORT") return Role.Support;
            return undefined;
    }
    return undefined;
}

function findMe(game: LcuGame, puuid: string) {
    const id = game.participantIdentities?.find(
        (identity) => identity.player?.puuid === puuid,
    )?.participantId;
    if (id === undefined) return undefined;
    return game.participants?.find((p) => p.participantId === id);
}

/**
 * Games from a history page that belong to the focus and have not been logged
 * yet. Only the summary is needed here; the details are fetched per game.
 */
export function pendingFocusGameIds(
    history: LcuGame[],
    puuid: string,
    focus: FocusChampion,
    since: number,
    known: Set<number>,
): number[] {
    return history
        .filter(
            (game) =>
                game.gameId !== undefined &&
                !known.has(game.gameId) &&
                (game.gameCreation ?? 0) >= since &&
                RIFT_QUEUES.has(game.queueId ?? -1) &&
                String(findMe(game, puuid)?.championId) === focus.championKey,
        )
        .map((game) => game.gameId!);
}

/** The lead at the frame closest to 15 minutes, if the game got that far. */
function leadAt15(
    timeline: LcuTimeline | undefined,
    meId: number,
    opponentId: number,
): LaneLead | undefined {
    const frame = timeline?.frames?.find(
        (f) => Math.round((f.timestamp ?? -1) / 60000) === 15,
    );
    const me = frame?.participantFrames?.[String(meId)];
    const them = frame?.participantFrames?.[String(opponentId)];
    if (!me || !them) return undefined;

    const cs = (f: typeof me) =>
        (f.minionsKilled ?? 0) + (f.jungleMinionsKilled ?? 0);

    return {
        gold: (me.totalGold ?? 0) - (them.totalGold ?? 0),
        xp: (me.xp ?? 0) - (them.xp ?? 0),
        cs: cs(me) - cs(them),
    };
}

/**
 * One full game turned into a focus game. The lane opponent is the one enemy
 * the client put in the same position; when it placed none, or several, the
 * game still counts toward volume but not toward coverage or lane level.
 *
 * Returns undefined when the game is not the focus: another champion, or the
 * focus champion played in a different role.
 */
export function parseFocusGame(
    game: LcuGame,
    timeline: LcuTimeline | undefined,
    puuid: string,
    focus: FocusChampion,
): FocusGame | undefined {
    const me = findMe(game, puuid);
    if (!me || me.participantId === undefined) return undefined;
    if (String(me.championId) !== focus.championKey) return undefined;

    const myRole = roleOf(me);
    // An undetected position is given the benefit of the doubt; a detected
    // one elsewhere means the champion was played off-role
    if (myRole !== undefined && myRole !== focus.role) return undefined;

    const opponents = (game.participants ?? []).filter(
        (p) => p.teamId !== me.teamId && roleOf(p) === focus.role,
    );
    const opponent = opponents.length === 1 ? opponents[0] : undefined;

    return {
        gameId: game.gameId!,
        championKey: focus.championKey,
        role: focus.role,
        playedAt: game.gameCreation ?? 0,
        win: me.stats?.win ?? false,
        opponentKey:
            opponent?.championId !== undefined
                ? String(opponent.championId)
                : undefined,
        at15:
            opponent?.participantId !== undefined
                ? leadAt15(timeline, me.participantId, opponent.participantId)
                : undefined,
    };
}
