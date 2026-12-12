import { Dataset } from "../models/dataset/Dataset";
import { Role } from "../models/Role";
import { LcuGame, MIN_GAME_SECONDS } from "../focus/lcu-games";
import { rolePickrates } from "../draft/pickrate";
import { getDuoWinrate } from "../rating/ratings";

/**
 * A climb played as a duo: the games two players play together in ranked
 * solo/duo, both players' rank over time, and what the session's rules say
 * about the next game. Everything comes from the client of the player who
 * keeps it; there is no server between the two.
 */

/** Ranked solo/duo: the queue a rush is played in. */
export const SOLO_DUO_QUEUE = 420;
/** Ranked queues where a duo partner can be found, flex included. */
const RANKED_QUEUES = new Set([420, 440]);

export type DuoPlayerLine = {
    championKey: string;
    kills: number;
    deaths: number;
    assists: number;
};

export type DuoGame = {
    gameId: number;
    playedAt: number;
    /** Seconds. */
    duration: number;
    win: boolean;
    me: DuoPlayerLine;
    partner: DuoPlayerLine;
};

export type DuoPlayer = {
    puuid: string;
    /** Riot ID, for display. */
    name: string;
};

type Identity = NonNullable<LcuGame["participantIdentities"]>[number];

export function playerName(identity: Identity | undefined) {
    const player = identity?.player;
    if (player?.gameName) {
        return player.tagLine
            ? `${player.gameName}#${player.tagLine}`
            : player.gameName;
    }
    return player?.summonerName || "Joueur";
}

/** Games of the history list to read in full: solo/duo since the start. */
export function pendingDuoGameIds(
    history: LcuGame[],
    since: number,
    known: Set<number>,
) {
    return history
        .filter(
            (game) =>
                game.gameId !== undefined &&
                !known.has(game.gameId) &&
                (game.gameCreation ?? 0) >= since &&
                (game.gameDuration ?? MIN_GAME_SECONDS) >= MIN_GAME_SECONDS &&
                game.queueId === SOLO_DUO_QUEUE,
        )
        .map((game) => game.gameId!);
}

function participantOf(game: LcuGame, puuid: string) {
    const id = game.participantIdentities?.find(
        (identity) => identity.player?.puuid === puuid,
    )?.participantId;
    if (id === undefined) return undefined;
    return game.participants?.find((p) => p.participantId === id);
}

function lineOf(p: NonNullable<LcuGame["participants"]>[number]) {
    return {
        championKey: String(p.championId),
        kills: p.stats?.kills ?? 0,
        deaths: p.stats?.deaths ?? 0,
        assists: p.stats?.assists ?? 0,
    };
}

/**
 * One full game as a duo game. `null` when the partner was not on your team,
 * a solo game; `undefined` when the game cannot be read.
 */
export function parseDuoGame(
    game: LcuGame,
    myPuuid: string,
    partnerPuuid: string,
): DuoGame | null | undefined {
    if (game.gameId === undefined) return undefined;
    const me = participantOf(game, myPuuid);
    if (!me || me.championId === undefined) return undefined;
    const partner = participantOf(game, partnerPuuid);
    if (!partner || partner.teamId !== me.teamId) return null;
    if (partner.championId === undefined) return undefined;

    return {
        gameId: game.gameId,
        playedAt: game.gameCreation ?? 0,
        duration: game.gameDuration ?? 0,
        win: me.stats?.win ?? false,
        me: lineOf(me),
        partner: lineOf(partner),
    };
}

export type Ally = DuoPlayer & { games: number; lastPlayed: number };

/**
 * The players found on your team more than once in these games: a duo
 * partner shows up game after game, a random ally once.
 */
export function frequentAllies(games: LcuGame[], myPuuid: string): Ally[] {
    const allies = new Map<string, Ally>();
    for (const game of games) {
        if (!RANKED_QUEUES.has(game.queueId ?? -1)) continue;
        const me = participantOf(game, myPuuid);
        if (!me) continue;
        for (const identity of game.participantIdentities ?? []) {
            const puuid = identity.player?.puuid;
            if (!puuid || puuid === myPuuid) continue;
            const p = game.participants?.find(
                (q) => q.participantId === identity.participantId,
            );
            if (p?.teamId !== me.teamId) continue;
            const seen = allies.get(puuid);
            const at = game.gameCreation ?? 0;
            allies.set(puuid, {
                puuid,
                name:
                    seen && seen.lastPlayed > at
                        ? seen.name
                        : playerName(identity),
                games: (seen?.games ?? 0) + 1,
                lastPlayed: Math.max(seen?.lastPlayed ?? 0, at),
            });
        }
    }
    return [...allies.values()]
        .filter((a) => a.games >= 2)
        .sort((a, b) => b.games - a.games || b.lastPlayed - a.lastPlayed);
}

// Ranks

export const TIERS = [
    "IRON",
    "BRONZE",
    "SILVER",
    "GOLD",
    "PLATINUM",
    "EMERALD",
    "DIAMOND",
    "MASTER",
    "GRANDMASTER",
    "CHALLENGER",
] as const;
export type Tier = (typeof TIERS)[number];

export const TIER_NAMES: Record<Tier, string> = {
    IRON: "Fer",
    BRONZE: "Bronze",
    SILVER: "Argent",
    GOLD: "Or",
    PLATINUM: "Platine",
    EMERALD: "Émeraude",
    DIAMOND: "Diamant",
    MASTER: "Master",
    GRANDMASTER: "Grandmaster",
    CHALLENGER: "Challenger",
};

const DIVISIONS = ["IV", "III", "II", "I"] as const;
export type Division = (typeof DIVISIONS)[number];

export type Rank = {
    tier: Tier;
    /** None from Master up. */
    division?: Division;
    lp: number;
    wins: number;
    losses: number;
};

/** Each division is 100 LP, so Master starts 28 divisions up. */
const APEX_POINTS = TIERS.indexOf("MASTER") * 400;
export const MASTER_POINTS = APEX_POINTS;

const isApex = (tier: Tier) => TIERS.indexOf(tier) >= TIERS.indexOf("MASTER");

/**
 * The solo/duo rank in the client's ranked stats: a rank, `null` for a player
 * not ranked this season, or `undefined` when the answer cannot be read.
 */
export function parseRankedStats(raw: unknown): Rank | null | undefined {
    if (!raw || typeof raw !== "object") return undefined;
    const stats = raw as {
        queueMap?: Record<string, unknown>;
        queues?: unknown[];
    };
    const queue = (stats.queueMap?.RANKED_SOLO_5x5 ??
        stats.queues?.find(
            (q) =>
                (q as { queueType?: string } | null)?.queueType ===
                "RANKED_SOLO_5x5",
        )) as
        | {
              tier?: string;
              division?: string;
              leaguePoints?: number;
              wins?: number;
              losses?: number;
          }
        | undefined;
    if (!queue) {
        return stats.queueMap || stats.queues ? null : undefined;
    }
    const tier = TIERS.find((t) => t === queue.tier);
    if (!tier) return null;
    const division = DIVISIONS.find((d) => d === queue.division);
    if (!isApex(tier) && !division) return undefined;
    return {
        tier,
        division: isApex(tier) ? undefined : division,
        lp: queue.leaguePoints ?? 0,
        wins: queue.wins ?? 0,
        losses: queue.losses ?? 0,
    };
}

/** A rank as one number on the ladder, 100 per division, Master at 2800. */
export function ladderPoints(rank: Pick<Rank, "tier" | "division" | "lp">) {
    if (isApex(rank.tier)) return APEX_POINTS + rank.lp;
    return (
        TIERS.indexOf(rank.tier) * 400 +
        DIVISIONS.indexOf(rank.division ?? "IV") * 100 +
        Math.min(rank.lp, 100)
    );
}

/** The division a number of ladder points is in, for an axis. */
export function rankAtPoints(points: number) {
    if (points >= APEX_POINTS) return "Master";
    const tier = TIERS[Math.floor(points / 400)] ?? "IRON";
    const division = DIVISIONS[Math.floor((points % 400) / 100)];
    return `${TIER_NAMES[tier]} ${division}`;
}

/** A point on the ladder as the client shows it: "Or IV · 84 LP". */
export function pointsLabel(points: number) {
    if (points >= APEX_POINTS) return `Master · ${points - APEX_POINTS} LP`;
    return `${rankAtPoints(points)} · ${points % 100} LP`;
}

export function formatRank(rank: Rank) {
    const name = rank.division
        ? `${TIER_NAMES[rank.tier]} ${rank.division}`
        : TIER_NAMES[rank.tier];
    return `${name} · ${rank.lp} LP`;
}

export type RankSnapshot = Rank & { at: number };

/** Keeps a snapshot only when the rank moved, so a log is its changes. */
export function addSnapshot(
    snapshots: RankSnapshot[],
    rank: Rank,
    at: number,
): RankSnapshot[] {
    const last = snapshots[snapshots.length - 1];
    if (
        last &&
        last.tier === rank.tier &&
        last.division === rank.division &&
        last.lp === rank.lp
    ) {
        return snapshots;
    }
    return [...snapshots, { ...rank, at }];
}

// Sessions

export type SessionRules = {
    /** Losses in a row that call for a pause. */
    pauseAfter: number;
    pauseMinutes: number;
    /** Losses in a row that end the session. */
    stopAfter: number;
    /** Games in a session. */
    maxGames: number;
};

export const DEFAULT_RULES: SessionRules = {
    pauseAfter: 2,
    pauseMinutes: 15,
    stopAfter: 3,
    maxGames: 6,
};

/** Three hours without a game end a session. */
export const SESSION_GAP = 3 * 60 * 60 * 1000;

const endOf = (game: DuoGame) => game.playedAt + game.duration * 1000;

/** The games of the session still going at `now`, oldest first. */
export function currentSession(games: DuoGame[], now: number) {
    const sorted = [...games].sort((a, b) => a.playedAt - b.playedAt);
    const session: DuoGame[] = [];
    for (let i = sorted.length - 1; i >= 0; i--) {
        const next = session[0];
        const gapTo = next ? next.playedAt : now;
        if (gapTo - endOf(sorted[i]) > SESSION_GAP) break;
        session.unshift(sorted[i]);
    }
    return session;
}

export function streakOf(games: DuoGame[]) {
    const sorted = [...games].sort((a, b) => a.playedAt - b.playedAt);
    const last = sorted[sorted.length - 1];
    if (!last) return undefined;
    let count = 0;
    for (let i = sorted.length - 1; i >= 0 && sorted[i].win === last.win; i--) {
        count++;
    }
    return { win: last.win, count };
}

export type SessionVerdict =
    | { kind: "fresh" }
    | { kind: "go"; lossStreak: number }
    | { kind: "pause"; until: number }
    | { kind: "stop"; reason: "losses" | "games" };

/** What the session's rules say about playing the next game now. */
export function sessionVerdict(
    session: DuoGame[],
    rules: SessionRules,
    now: number,
): SessionVerdict {
    if (session.length === 0) return { kind: "fresh" };
    const streak = streakOf(session)!;
    const lossStreak = streak.win ? 0 : streak.count;
    if (lossStreak >= rules.stopAfter)
        return { kind: "stop", reason: "losses" };
    if (session.length >= rules.maxGames) {
        return { kind: "stop", reason: "games" };
    }
    if (lossStreak >= rules.pauseAfter) {
        const until =
            endOf(session[session.length - 1]) + rules.pauseMinutes * 60000;
        if (now < until) return { kind: "pause", until };
    }
    return { kind: "go", lossStreak };
}

// Reviews

/** Monday, 00:00 local time, of the week a time is in. */
export function weekStart(time: number) {
    const date = new Date(time);
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
    return date.getTime();
}

export type WeekSummary = {
    start: number;
    games: number;
    wins: number;
    /** Causes of the losses, most frequent first. */
    lossCauses: [string, number][];
};

export function weeklySummaries(
    games: DuoGame[],
    causeOf: (gameId: number) => string | undefined,
): WeekSummary[] {
    const weeks = new Map<number, DuoGame[]>();
    for (const game of games) {
        const start = weekStart(game.playedAt);
        weeks.set(start, [...(weeks.get(start) ?? []), game]);
    }
    return [...weeks.entries()]
        .sort(([a], [b]) => b - a)
        .map(([start, list]) => {
            const causes = new Map<string, number>();
            for (const game of list) {
                const cause = game.win ? undefined : causeOf(game.gameId);
                if (cause) causes.set(cause, (causes.get(cause) ?? 0) + 1);
            }
            return {
                start,
                games: list.length,
                wins: list.filter((g) => g.win).length,
                lossCauses: [...causes.entries()].sort((a, b) => b[1] - a[1]),
            };
        });
}

export type PlayedPair = {
    mine: string;
    theirs: string;
    games: number;
    wins: number;
};

/** The champion pairs you played together, most played first. */
export function playedPairs(games: DuoGame[]): PlayedPair[] {
    const pairs = new Map<string, PlayedPair>();
    for (const game of games) {
        const key = `${game.me.championKey}:${game.partner.championKey}`;
        const pair = pairs.get(key) ?? {
            mine: game.me.championKey,
            theirs: game.partner.championKey,
            games: 0,
            wins: 0,
        };
        pair.games++;
        if (game.win) pair.wins++;
        pairs.set(key, pair);
    }
    return [...pairs.values()].sort(
        (a, b) => b.games - a.games || b.wins - a.wins,
    );
}

// Champion pools, from the dataset

export type PairSynergy = {
    games: number;
    wins: number;
    /** What the two champions win together if they did not help each other. */
    expected: number;
    /** Winrate together minus `expected`. */
    delta: number;
};

/**
 * How two champions do together against what each does alone: a pair whose
 * kits help each other wins more than their two winrates add up to.
 */
export function pairSynergy(
    dataset: Dataset,
    mine: string,
    myRole: Role,
    theirs: string,
    theirRole: Role,
): PairSynergy | undefined {
    const a = dataset.championData[mine]?.statsByRole[myRole];
    const b = dataset.championData[theirs]?.statsByRole[theirRole];
    const together = a?.synergy[theirRole]?.[theirs];
    if (!a?.games || !b?.games || !together?.games) return undefined;
    const expected = getDuoWinrate(a.wins / a.games, b.wins / b.games);
    return {
        games: together.games,
        wins: together.wins,
        expected,
        delta: together.wins / together.games - expected,
    };
}

export type PoolChampion = {
    championKey: string;
    games: number;
    wins: number;
    pickrate: number;
};

/** The best winrates among the champions commonly played in a role. */
export function bestInRole(
    dataset: Dataset,
    role: Role,
    minPickrate: number,
    limit: number,
): PoolChampion[] {
    const pickrate = rolePickrates(dataset);
    return Object.keys(dataset.championData)
        .map((championKey) => {
            const stats = dataset.championData[championKey].statsByRole[role];
            return {
                championKey,
                games: stats?.games ?? 0,
                wins: stats?.wins ?? 0,
                pickrate: pickrate(championKey, role),
            };
        })
        .filter((c) => c.games > 0 && c.pickrate >= minPickrate)
        .sort((a, b) => b.wins / b.games - a.wins / a.games)
        .slice(0, limit);
}

export type BestPair = PairSynergy & { mine: string; theirs: string };

/**
 * The pairs of common picks that win the most beyond what their two
 * winrates promise, on enough games together to be more than noise.
 */
export function bestPairs(
    dataset: Dataset,
    myRole: Role,
    theirRole: Role,
    options: {
        minGames: number;
        minPickrate: number;
        limit: number;
        /** Only these champions, when given: the two pools. */
        among?: { mine: string[]; theirs: string[] };
    },
): BestPair[] {
    const allowedMine = options.among && new Set(options.among.mine);
    const allowedTheirs = options.among && new Set(options.among.theirs);
    const pickrate = rolePickrates(dataset);
    const pairs: BestPair[] = [];
    for (const mine of Object.keys(dataset.championData)) {
        if (allowedMine && !allowedMine.has(mine)) continue;
        if (pickrate(mine, myRole) < options.minPickrate) continue;
        const partners =
            dataset.championData[mine].statsByRole[myRole]?.synergy[
                theirRole
            ] ?? {};
        for (const theirs of Object.keys(partners)) {
            if (theirs === mine) continue;
            if (allowedTheirs && !allowedTheirs.has(theirs)) continue;
            if (pickrate(theirs, theirRole) < options.minPickrate) continue;
            if ((partners[theirs]?.games ?? 0) < options.minGames) continue;
            const synergy = pairSynergy(
                dataset,
                mine,
                myRole,
                theirs,
                theirRole,
            );
            if (synergy) pairs.push({ ...synergy, mine, theirs });
        }
    }
    return pairs.sort((a, b) => b.delta - a.delta).slice(0, options.limit);
}
