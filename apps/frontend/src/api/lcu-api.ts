import { invoke } from "@tauri-apps/api/core";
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
        LcuChampionMastery[] | null;
}

export type LcuMatchHistory = {
    games?: {
        games?: {
            queueId?: number;
            participants?: {
                participantId?: number;
                championId?: number;
                stats?: { win?: boolean };
                timeline?: { lane?: string; role?: string };
            }[];
            participantIdentities?: {
                participantId?: number;
                player?: { puuid?: string };
            }[];
        }[];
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
