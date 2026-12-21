import { Role } from "@draftgap/core/src/models/Role";
import type { BacktestDraft } from "@draftgap/core/src/backtest/backtest";
import { MIN_GAME_SECONDS } from "@draftgap/core/src/draft/calibration";

export type DatedDraft = BacktestDraft & {
    matchId: string;
    startedAt: number;
    gameVersion: string;
    duration: number;
    queueId: number;
};

/** Ranked solo/duo. Normal games say little about drafting. */
export const RANKED_SOLO_QUEUE = 420;

type RiotMatch = {
    info?: {
        queueId?: number;
        gameVersion?: string;
        gameStartTimestamp?: number;
        gameDuration?: number;
        participants?: {
            championId?: number;
            teamId?: number;
            teamPosition?: string;
            win?: boolean;
            gameEndedInEarlySurrender?: boolean;
        }[];
    };
};

function roleFromTeamPosition(position: string | undefined): Role | undefined {
    switch (position) {
        case "TOP":
            return Role.Top;
        case "JUNGLE":
            return Role.Jungle;
        case "MIDDLE":
            return Role.Middle;
        case "BOTTOM":
            return Role.Bottom;
        case "UTILITY":
            return Role.Support;
        default:
            return undefined;
    }
}

/**
 * A personal development key allows 20 requests per second and 100 per two
 * minutes, and the second limit is the binding one — hence the deliberate
 * pacing rather than firing requests in parallel.
 */
const REQUEST_INTERVAL_MS = 1300;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function riotFetch<T>(url: string, apiKey: string): Promise<T> {
    for (let attempt = 0; attempt < 5; attempt++) {
        const response = await fetch(url, {
            headers: { "X-Riot-Token": apiKey },
        });

        if (response.status === 429) {
            const retryAfter = Number(
                response.headers.get("Retry-After") ?? 10,
            );
            console.warn(`Rate limited, waiting ${retryAfter}s`);
            await sleep(retryAfter * 1000);
            continue;
        }
        if (!response.ok) {
            throw new Error(
                `${response.status} ${response.statusText}: ${url}`,
            );
        }

        return (await response.json()) as T;
    }

    throw new Error(`Gave up after repeated rate limiting: ${url}`);
}

export async function getPuuid(
    riotId: string,
    regionalHost: string,
    apiKey: string,
) {
    const [gameName, tagLine] = riotId.split("#");
    if (!gameName || !tagLine) {
        throw new Error(`Expected a Riot ID like "Name#TAG", got "${riotId}"`);
    }

    const account = await riotFetch<{ puuid: string }>(
        `https://${regionalHost}/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(gameName)}/${encodeURIComponent(tagLine)}`,
        apiKey,
    );

    return account.puuid;
}

/**
 * Turn a player's recent ranked games into drafts to score.
 *
 * The outcome is always expressed from blue side's point of view, so the
 * player's own results do not bias which side the model is asked to predict.
 */
export async function fetchDrafts(
    puuid: string,
    regionalHost: string,
    apiKey: string,
    count: number,
): Promise<{ drafts: DatedDraft[]; gameVersions: Set<string> }> {
    const matchIds: string[] = [];
    while (matchIds.length < count) {
        const batch = await riotFetch<string[]>(
            `https://${regionalHost}/lol/match/v5/matches/by-puuid/${puuid}/ids?queue=${RANKED_SOLO_QUEUE}&start=${matchIds.length}&count=${Math.min(100, count - matchIds.length)}`,
            apiKey,
        );
        if (batch.length === 0) break;
        matchIds.push(...batch);
        await sleep(REQUEST_INTERVAL_MS);
    }

    const drafts: DatedDraft[] = [];
    const gameVersions = new Set<string>();

    for (const [index, matchId] of matchIds.entries()) {
        const match = await riotFetch<RiotMatch>(
            `https://${regionalHost}/lol/match/v5/matches/${matchId}`,
            apiKey,
        );
        await sleep(REQUEST_INTERVAL_MS);

        const draft = toDatedDraft(matchId, match);
        if (!draft) continue;
        gameVersions.add(draft.gameVersion);
        drafts.push(draft);

        if ((index + 1) % 10 === 0) {
            console.log(`  fetched ${index + 1}/${matchIds.length} matches`);
        }
    }

    return { drafts, gameVersions };
}

export function toDatedDraft(matchId: string, match: RiotMatch): DatedDraft | undefined {
    const info = match.info;
    if (!info || info.queueId !== RANKED_SOLO_QUEUE || !info.gameVersion ||
        !info.gameStartTimestamp || !Number.isSafeInteger(info.gameStartTimestamp) ||
        !info.gameDuration || info.gameDuration < MIN_GAME_SECONDS ||
        info.participants?.length !== 10) return;

    const blue: DatedDraft["allyTeam"] = {};
    const red: DatedDraft["enemyTeam"] = {};
    const allyWon = info.participants.find((p) => p.teamId === 100)?.win;
    if (typeof allyWon !== "boolean") return;
    for (const p of info.participants) {
        const role = roleFromTeamPosition(p.teamPosition);
        if (role === undefined || !p.championId || p.gameEndedInEarlySurrender ||
            (p.teamId !== 100 && p.teamId !== 200) ||
            p.win !== (p.teamId === 100 ? allyWon : !allyWon)) return;
        const team = p.teamId === 100 ? blue : red;
        if (team[role]) return;
        team[role] = String(p.championId);
    }
    return {
        matchId, startedAt: info.gameStartTimestamp, gameVersion: info.gameVersion,
        duration: info.gameDuration, queueId: info.queueId,
        allyTeam: blue, enemyTeam: red, allyWon,
    };
}
