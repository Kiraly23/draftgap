import { Role } from "@draftgap/core/src/models/Role";
import type { BacktestDraft } from "@draftgap/core/src/backtest/backtest";

/** Ranked solo/duo. Normal games say little about drafting. */
export const RANKED_SOLO_QUEUE = 420;

type RiotMatch = {
    info?: {
        queueId?: number;
        gameVersion?: string;
        participants?: {
            championId?: number;
            teamId?: number;
            teamPosition?: string;
            win?: boolean;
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
): Promise<{ drafts: BacktestDraft[]; gameVersions: Set<string> }> {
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

    const drafts: BacktestDraft[] = [];
    const gameVersions = new Set<string>();

    for (const [index, matchId] of matchIds.entries()) {
        const match = await riotFetch<RiotMatch>(
            `https://${regionalHost}/lol/match/v5/matches/${matchId}`,
            apiKey,
        );
        await sleep(REQUEST_INTERVAL_MS);

        const participants = match.info?.participants ?? [];
        if (participants.length !== 10) continue;

        const blue: BacktestDraft["allyTeam"] = {};
        const red: BacktestDraft["allyTeam"] = {};
        let complete = true;

        for (const participant of participants) {
            const role = roleFromTeamPosition(participant.teamPosition);
            if (role === undefined || !participant.championId) {
                complete = false;
                break;
            }
            const team = participant.teamId === 100 ? blue : red;
            team[role] = String(participant.championId);
        }

        // Remakes and games with unresolved positions are not drafts
        if (
            !complete ||
            Object.keys(blue).length !== 5 ||
            Object.keys(red).length !== 5
        ) {
            continue;
        }

        if (match.info?.gameVersion) gameVersions.add(match.info.gameVersion);

        drafts.push({
            allyTeam: blue,
            enemyTeam: red,
            allyWon: Boolean(participants.find((p) => p.teamId === 100)?.win),
        });

        if ((index + 1) % 10 === 0) {
            console.log(`  fetched ${index + 1}/${matchIds.length} matches`);
        }
    }

    return { drafts, gameVersions };
}
