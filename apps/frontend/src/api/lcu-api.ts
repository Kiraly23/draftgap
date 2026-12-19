import { invoke } from "@tauri-apps/api/core";
import type { LcuGame, LcuTimeline } from "@draftgap/core/src/focus/lcu-games";
import type { DpmBuild } from "@draftgap/core/src/focus/dpm";
import {
    LolChampSelectChampSelectSession,
    LolChampSelectGridChampions,
    LolSummonerSummoner,
} from "../types/Lcu";

export async function getChampSelectSession(): Promise<LolChampSelectChampSelectSession | null> {
    return (await invoke(
        "get_champ_select_session",
    )) as LolChampSelectChampSelectSession | null;
}

/** The game being loaded or played; parsed by `parseGameflowSession`. */
export async function getGameflowSession(): Promise<unknown> {
    return await invoke("get_gameflow_session");
}

export async function getCurrentSummoner(): Promise<LolSummonerSummoner | null> {
    return (await invoke("get_current_summoner")) as LolSummonerSummoner | null;
}

export async function getGridChampions(): Promise<LolChampSelectGridChampions | null> {
    return (await invoke(
        "get_grid_champions",
    )) as LolChampSelectGridChampions | null;
}

export async function getPickableChampionIds(): Promise<number[] | null> {
    return (await invoke("get_pickable_champion_ids")) as number[] | null;
}

export type LcuChampionMastery = {
    championId?: number;
    championLevel?: number;
    championPoints?: number;
};

/**
 * Mastery accumulates over every game you have ever played on a champion, so
 * unlike a winrate it stays meaningful with a handful of games — it measures
 * familiarity, not performance.
 */
export async function getChampionMastery(): Promise<
    LcuChampionMastery[] | null
> {
    return (await invoke("get_champion_mastery")) as
        | LcuChampionMastery[]
        | null;
}

export type LcuMatchHistory = {
    games?: {
        games?: LcuGame[];
    };
};

/**
 * Your recent games. The LCU only serves history the client has cached and caps
 * a request at 200 games, so this is a partial view of your account.
 */
export async function getMatchHistory(
    begIndex = 0,
    endIndex = 199,
): Promise<LcuMatchHistory | null> {
    return (await invoke("get_match_history", {
        begIndex,
        endIndex,
    })) as LcuMatchHistory | null;
}

/**
 * Another player's recent games, by puuid, the way the client shows them on
 * a profile.
 */
export async function getPlayerMatchHistory(
    puuid: string,
    begIndex = 0,
    endIndex = 49,
): Promise<LcuMatchHistory | null> {
    return (await invoke("get_player_match_history", {
        puuid,
        begIndex,
        endIndex,
    })) as LcuMatchHistory | null;
}

/** A player's ranked queues; parsed by `parseRankedStats`. */
export async function getRankedStats(puuid: string): Promise<unknown> {
    return await invoke("get_ranked_stats", { puuid });
}

/** The client's friend list; read by `findFriend`. */
export async function getFriends(): Promise<unknown> {
    return await invoke("get_friends");
}

/** One full game, with all ten participants. */
export async function getMatch(gameId: number): Promise<LcuGame | null> {
    return (await invoke("get_match", { gameId })) as LcuGame | null;
}

/** Minute-by-minute gold, XP and creeps for every participant of a game. */
export async function getMatchTimeline(
    gameId: number,
): Promise<LcuTimeline | null> {
    return (await invoke("get_match_timeline", {
        gameId,
    })) as LcuTimeline | null;
}

/**
 * Lane figures at 15 minutes from dpm.lol, fetched through the desktop app:
 * dpm.lol does not answer requests from other origins.
 */
export async function getDpmBuild(
    champion: string,
    lane: string,
    tier: string,
    patch: string,
): Promise<DpmBuild | null> {
    return (await invoke("get_dpm_build", {
        champion,
        lane,
        tier,
        patch,
    })) as DpmBuild | null;
}

/** Reads a client path the build import needs (rune pages, item sets). */
export async function lcuRead<T>(path: string): Promise<T | null> {
    return (await invoke("lcu_read", { path })) as T | null;
}

/** Writes to the client for the build import; see `lcu_write` for what is allowed. */
export async function lcuWrite<T = unknown>(
    method: "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    body?: unknown,
): Promise<T | null> {
    return (await invoke("lcu_write", { method, path, body })) as T | null;
}
