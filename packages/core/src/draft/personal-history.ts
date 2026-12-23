import { analyzeChampion } from "./analysis";
import { fitPersonalEdges } from "./personal-model";
import { personalStatsKey, type PersonalStats } from "./personal-stats";
import type { PoolData } from "../duo/duo";
import {
    assignPositions,
    findMe,
    LcuGame,
    LcuTimeline,
    MIN_GAME_SECONDS,
    RIFT_QUEUES,
} from "../focus/lcu-games";
import { isMainRole } from "../focus/pool-plan";
import { Role, ROLES } from "../models/Role";

/** One of your games, as kept on disk for the account that played it. */
export type HistoryGame = {
    gameId: number;
    championKey: string;
    /** Where you really were on the map. Absent until read, or unreadable. */
    role?: Role;
    /** The full game was read: a role still absent will not come. */
    roleRead?: boolean;
    playedAt: number;
    /** "16.24", when the client says it. */
    patch?: string;
    queueId: number;
    win: boolean;
};

export type PersonalHistory = {
    games: HistoryGame[];
    /** Mastery points by champion. */
    mastery: Record<string, number>;
    syncedAt?: number;
};

export const EMPTY_HISTORY: PersonalHistory = { games: [], mastery: {} };

/** The most recent ones are kept: several seasons. */
export const MAX_HISTORY_GAMES = 3000;

/** Queues that can be told apart, solo/duo alone being used unless asked. */
export const HISTORY_QUEUES = {
    solo: [420],
    flex: [440],
    normal: [400, 430, 480, 490],
} as const;
export type HistoryQueue = keyof typeof HISTORY_QUEUES;
export const isHistoryQueue = (value: unknown): value is HistoryQueue =>
    typeof value === "string" && Object.hasOwn(HISTORY_QUEUES, value);

/**
 * Below this many games over 30 days, a champion's strength in a role is too
 * uncertain (more than 2 points) to say what was expected of you on it.
 */
export const MIN_STRENGTH_GAMES = 500;

/** A game is worth about this many mastery points. */
const POINTS_PER_GAME = 1000;

/** A game of the history list, without its role: the client's is unreliable. */
export function readHistoryGame(
    game: LcuGame,
    puuid: string,
): HistoryGame | undefined {
    const me = findMe(game, puuid);
    if (
        !game.gameId ||
        !game.gameCreation ||
        !me?.championId ||
        typeof me.stats?.win !== "boolean" ||
        !RIFT_QUEUES.has(game.queueId ?? -1) ||
        (game.gameDuration ?? MIN_GAME_SECONDS) < MIN_GAME_SECONDS
    ) {
        return undefined;
    }
    return {
        gameId: game.gameId,
        championKey: String(me.championId),
        // Smite is enough; the others wait for the map
        role: readHistoryRole(game, undefined, puuid),
        playedAt: game.gameCreation,
        patch: /^\d+\.\d+/.exec(game.gameVersion ?? "")?.[0],
        queueId: game.queueId!,
        win: me.stats.win,
    };
}

/**
 * The role you played, from where you were on the map. Without a timeline only
 * Smite tells it for sure: the client's labels are wrong too often.
 */
export function readHistoryRole(
    game: LcuGame,
    timeline: LcuTimeline | undefined,
    puuid: string,
) {
    const id = findMe(game, puuid)?.participantId;
    if (id === undefined) return undefined;
    const fromMap = !!timeline?.frames?.length;
    const role = assignPositions(game, timeline).get(id);
    return fromMap || role === Role.Jungle ? role : undefined;
}

/** Each game once, the latest first; what was read of a known one stays. */
export function mergeHistory(known: HistoryGame[], found: HistoryGame[]) {
    const byId = new Map(found.map((g) => [g.gameId, g]));
    for (const game of known) {
        byId.set(game.gameId, { ...byId.get(game.gameId), ...game });
    }
    return [...byId.values()]
        .sort((a, b) => b.playedAt - a.playedAt)
        .slice(0, MAX_HISTORY_GAMES);
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
    !!value && typeof value === "object" && !Array.isArray(value);
const isPositive = (value: unknown): value is number =>
    typeof value === "number" && Number.isFinite(value) && value > 0;

function isHistoryGame(value: unknown): value is HistoryGame {
    return (
        isRecord(value) &&
        isPositive(value.gameId) &&
        isPositive(value.playedAt) &&
        isPositive(value.queueId) &&
        typeof value.championKey === "string" &&
        typeof value.win === "boolean" &&
        (value.patch === undefined || typeof value.patch === "string") &&
        (value.role === undefined || ROLES.includes(value.role as Role))
    );
}

/** A saved history without its damaged parts; `damaged` tells there were. */
export function parseHistory(value: unknown) {
    if (!isRecord(value)) throw new Error("not a history");
    const saved = Array.isArray(value.games) ? value.games : [];
    const games = saved.filter(isHistoryGame);
    const points = isRecord(value.mastery) ? Object.entries(value.mastery) : [];
    const mastery = Object.fromEntries(
        points.filter((entry): entry is [string, number] =>
            isPositive(entry[1]),
        ),
    );
    const history: PersonalHistory = {
        games: mergeHistory([], games),
        mastery,
        syncedAt: isPositive(value.syncedAt) ? value.syncedAt : undefined,
    };
    return {
        history,
        damaged:
            !Array.isArray(value.games) ||
            games.length < saved.length ||
            Object.keys(mastery).length < points.length,
    };
}

/**
 * Your history as the draft score uses it. Results only count in the queues
 * asked for; having played a champion counts from any of them.
 */
export function buildPersonalStats(
    data: PoolData,
    history: PersonalHistory,
    queues: readonly HistoryQueue[],
    now: number,
): PersonalStats {
    const counted = new Set<number>(queues.flatMap((q) => HISTORY_QUEUES[q]));
    const located = history.games.filter(
        (g): g is HistoryGame & { role: Role } => g.role !== undefined,
    );

    const strengths = new Map<string, number | undefined>();
    const strengthOf = (championKey: string, role: Role) => {
        const key = personalStatsKey(championKey, role);
        if (!strengths.has(key)) {
            const games =
                data.month.championData[championKey]?.statsByRole[role]?.games;
            strengths.set(
                key,
                (games ?? 0) >= MIN_STRENGTH_GAMES
                    ? analyzeChampion(
                          data.patch,
                          data.month,
                          role,
                          championKey,
                          data.priors.champion,
                      ).rating
                    : undefined,
            );
        }
        return strengths.get(key);
    };
    const edges = fitPersonalEdges(
        located.filter((g) => counted.has(g.queueId)),
        strengthOf,
        now,
    );

    const practice: Record<string, number> = {};
    for (const game of located) {
        const key = personalStatsKey(game.championKey, game.role);
        practice[key] = (practice[key] ?? 0) + POINTS_PER_GAME;
    }
    // The points hold the games already: the larger of the two counts
    for (const [championKey, points] of Object.entries(history.mastery)) {
        const role = ROLES.find((r) => isMainRole(data, r, championKey));
        if (role === undefined) continue;
        const key = personalStatsKey(championKey, role);
        practice[key] = Math.max(practice[key] ?? 0, points);
    }
    return { edges, practice };
}

/** Whether anything known of you can change a pick in this role. */
export function knowsRole(stats: PersonalStats, role: Role) {
    return [stats.edges, stats.practice].some((record) =>
        Object.keys(record).some((key) => key.endsWith(`:${role}`)),
    );
}
