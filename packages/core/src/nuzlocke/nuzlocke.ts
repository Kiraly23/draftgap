import { Dataset } from "../models/dataset/Dataset";
import { Role } from "../models/Role";
import { lanePartnerRole } from "../focus/focus-analysis";
import {
    assignPositions,
    findMe,
    LcuGame,
    LcuTimeline,
    MIN_GAME_SECONDS,
    RIFT_QUEUES,
} from "../focus/lcu-games";
import { rolePickrates } from "../draft/pickrate";

/**
 * A Nuzlocke run: a box of champions you may play, where a loss kills the
 * champion for good and a win captures the enemy you faced.
 *
 * With one capture per win and one death per loss, the box size is a random
 * walk: at a 50% winrate, three starters reach ten champions before the box
 * empties 30% of the time (gambler's ruin, N/K). Arenas give back a champion
 * every few wins so a run does not end on its first bad streak.
 */

/** Wins between two arenas; each arena earns one revive. */
export const WINS_PER_ARENA = 5;

export const STARTER_COUNT = 3;

/**
 * Share of a role's games a champion needs to be drawn as a starter: the
 * common picks, so a run starts on champions really played there.
 */
export const STARTER_MIN_PICKRATE = 0.01;

/**
 * Share of a role's games a champion needs to be captured into a box of that
 * role. Lower than for starters: Seraphine or Senna bottom count, a support
 * nobody plays there does not.
 */
export const CAPTURE_MIN_PICKRATE = 0.005;

/** One game of the run, as read from the client's match history. */
export type NuzlockeGame = {
    gameId: number;
    playedAt: number;
    championKey: string;
    win: boolean;
    /** The position you held, when it could be read. */
    role?: Role;
    /** The enemy champion in each position that could be told apart. */
    enemies: Partial<Record<Role, string>>;
    pentaKill: boolean;
};

/** What you do by hand: spend a revive or a free capture, or fix the box. */
export type NuzlockeAction =
    | { type: "revive"; championKey: string; at: number }
    | { type: "capture"; championKey: string; at: number }
    | { type: "kill"; championKey: string; at: number };

export type NuzlockeRun = {
    startedAt: number;
    /** The role the box is built for; captures must be playable there. */
    role: Role;
    starters: string[];
    actions: NuzlockeAction[];
    /** Games left out by hand: a misread game, or one you were autofilled in. */
    ignoredGames: number[];
    nicknames: Record<string, string>;
    /** Restrict your suggestions in the draft table to your living champions. */
    onlyBox: boolean;
};

export type BoxOrigin = "starter" | "capture" | "shiny" | "manual";

export type BoxChampion = {
    championKey: string;
    origin: BoxOrigin;
    joinedAt: number;
    wins: number;
    losses: number;
    /** Set while dead. */
    diedAt?: number;
    /** Your lane opponent in the game it died in, when known. */
    killedBy?: string;
};

/** Why a win captured nothing. */
export type MissedCapture =
    /** Your lane opponent could not be read from the game. */
    | "unknown"
    /** Already in the box or the graveyard, and so was the fallback. */
    | "dupe"
    /** Not played in the box's role, nor the fallback. */
    | "offrole";

export type JournalEntry =
    | {
          kind: "win";
          at: number;
          game: NuzlockeGame;
          capture?: string;
          missed?: MissedCapture;
          /** The arena this win completed. */
          arena?: number;
      }
    | { kind: "loss"; at: number; game: NuzlockeGame; killedBy?: string }
    /** Played with a champion not alive in the box: does not count. */
    | { kind: "outside"; at: number; game: NuzlockeGame }
    | { kind: "ignored"; at: number; game: NuzlockeGame }
    /** `spent`: paid with a revive or a free capture, otherwise by hand. */
    | { kind: "revive"; at: number; championKey: string; spent: boolean }
    | { kind: "capture"; at: number; championKey: string; spent: boolean }
    | { kind: "kill"; at: number; championKey: string };

export type NuzlockeState = {
    box: BoxChampion[];
    graveyard: BoxChampion[];
    /** Newest first. */
    journal: JournalEntry[];
    wins: number;
    losses: number;
    arenas: number;
    /** Revives earned at arenas and not yet spent. */
    revives: number;
    /** Captures of your choice earned by pentakills and not yet spent. */
    freeCaptures: number;
    /** The largest the box has been. */
    peak: number;
    /** Box empty with nothing left to bring a champion back: the run is over. */
    wiped: boolean;
};

const opponentRole = (game: NuzlockeGame, runRole: Role) =>
    game.role ?? runRole;

/**
 * Replays the run from its starters through every game and action in time
 * order. Nothing is stored but the inputs, so ignoring a misread game or
 * undoing an action gives the box it would have been.
 *
 * `canPlay` says whether a champion is played in the box's role.
 */
export function replayRun(
    run: NuzlockeRun,
    games: NuzlockeGame[],
    canPlay: (championKey: string) => boolean,
): NuzlockeState {
    const alive = new Map<string, BoxChampion>();
    const dead = new Map<string, BoxChampion>();
    const journal: JournalEntry[] = [];
    let wins = 0;
    let losses = 0;
    let arenas = 0;
    let revives = 0;
    let freeCaptures = 0;
    let peak = 0;

    for (const championKey of run.starters) {
        alive.set(championKey, {
            championKey,
            origin: "starter",
            joinedAt: run.startedAt,
            wins: 0,
            losses: 0,
        });
    }
    peak = alive.size;

    const seen = (key: string) => alive.has(key) || dead.has(key);
    const ignored = new Set(run.ignoredGames);

    const events = [
        ...games
            .filter((game) => game.playedAt >= run.startedAt)
            .map((game) => ({ at: game.playedAt, game, order: 0 })),
        ...run.actions.map((action) => ({ at: action.at, action, order: 1 })),
    ].sort((a, b) => a.at - b.at || a.order - b.order);

    for (const event of events) {
        if ("game" in event) {
            const { game } = event;
            const champion = alive.get(game.championKey);

            if (ignored.has(game.gameId)) {
                journal.push({ kind: "ignored", at: game.playedAt, game });
                continue;
            }
            if (!champion) {
                journal.push({ kind: "outside", at: game.playedAt, game });
                continue;
            }

            if (game.pentaKill) freeCaptures++;
            const role = opponentRole(game, run.role);
            const opponent = game.enemies[role];

            if (game.win) {
                wins++;
                champion.wins++;

                const partnerRole = lanePartnerRole(role);
                const fallback =
                    partnerRole !== undefined
                        ? game.enemies[partnerRole]
                        : undefined;
                const capture = [opponent, fallback].find(
                    (key): key is string =>
                        key !== undefined && !seen(key) && canPlay(key),
                );

                let missed: MissedCapture | undefined;
                if (capture) {
                    alive.set(capture, {
                        championKey: capture,
                        origin: "capture",
                        joinedAt: game.playedAt,
                        wins: 0,
                        losses: 0,
                    });
                } else if (opponent === undefined) {
                    missed = "unknown";
                } else {
                    missed = seen(opponent) ? "dupe" : "offrole";
                }

                let arena: number | undefined;
                if (wins % WINS_PER_ARENA === 0) {
                    arenas++;
                    revives++;
                    arena = arenas;
                }

                journal.push({
                    kind: "win",
                    at: game.playedAt,
                    game,
                    capture,
                    missed,
                    arena,
                });
            } else {
                losses++;
                champion.losses++;
                champion.diedAt = game.playedAt;
                champion.killedBy = opponent;
                alive.delete(champion.championKey);
                dead.set(champion.championKey, champion);
                journal.push({
                    kind: "loss",
                    at: game.playedAt,
                    game,
                    killedBy: opponent,
                });
            }
        } else {
            const { action } = event;
            const key = action.championKey;

            if (action.type === "revive") {
                const champion = dead.get(key);
                if (!champion) continue;
                const spent = revives > 0;
                if (spent) revives--;
                dead.delete(key);
                champion.diedAt = undefined;
                champion.killedBy = undefined;
                alive.set(key, champion);
                journal.push({
                    kind: "revive",
                    at: action.at,
                    championKey: key,
                    spent,
                });
            } else if (action.type === "capture") {
                if (seen(key)) continue;
                const spent = freeCaptures > 0;
                if (spent) freeCaptures--;
                alive.set(key, {
                    championKey: key,
                    origin: spent ? "shiny" : "manual",
                    joinedAt: action.at,
                    wins: 0,
                    losses: 0,
                });
                journal.push({
                    kind: "capture",
                    at: action.at,
                    championKey: key,
                    spent,
                });
            } else {
                const champion = alive.get(key);
                if (!champion) continue;
                champion.diedAt = action.at;
                alive.delete(key);
                dead.set(key, champion);
                journal.push({ kind: "kill", at: action.at, championKey: key });
            }
        }

        peak = Math.max(peak, alive.size);
    }

    return {
        box: [...alive.values()],
        graveyard: [...dead.values()].sort(
            (a, b) => (b.diedAt ?? 0) - (a.diedAt ?? 0),
        ),
        journal: journal.reverse(),
        wins,
        losses,
        arenas,
        revives,
        freeCaptures,
        peak,
        wiped: alive.size === 0 && revives === 0 && freeCaptures === 0,
    };
}

/**
 * Games from a history page the run has not read yet. Every Summoner's Rift
 * game since the start is read, not only those on a box champion: a game on
 * another champion is shown as outside the run rather than silently dropped.
 */
export function pendingNuzlockeGameIds(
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
                RIFT_QUEUES.has(game.queueId ?? -1),
        )
        .map((game) => game.gameId!);
}

/**
 * One full game turned into a run game: your champion, the result, and the
 * enemy in each position. A position two enemies were both read in is left
 * out rather than guessed.
 */
export function parseNuzlockeGame(
    game: LcuGame,
    timeline: LcuTimeline | undefined,
    puuid: string,
): NuzlockeGame | undefined {
    if (game.gameId === undefined) return undefined;
    if (!RIFT_QUEUES.has(game.queueId ?? -1)) return undefined;
    if ((game.gameDuration ?? MIN_GAME_SECONDS) < MIN_GAME_SECONDS) {
        return undefined;
    }

    const me = findMe(game, puuid);
    if (!me || me.participantId === undefined || me.championId === undefined) {
        return undefined;
    }

    const positions = assignPositions(game, timeline);
    const byRole = new Map<Role, string[]>();
    for (const p of game.participants ?? []) {
        if (p.teamId === me.teamId) continue;
        if (p.participantId === undefined || p.championId === undefined) {
            continue;
        }
        const role = positions.get(p.participantId);
        if (role === undefined) continue;
        byRole.set(role, [...(byRole.get(role) ?? []), String(p.championId)]);
    }

    const enemies: Partial<Record<Role, string>> = {};
    for (const [role, keys] of byRole) {
        if (keys.length === 1) enemies[role] = keys[0];
    }

    return {
        gameId: game.gameId,
        playedAt: game.gameCreation ?? 0,
        championKey: String(me.championId),
        win: me.stats?.win ?? false,
        role: positions.get(me.participantId),
        enemies,
        pentaKill: (me.stats?.pentaKills ?? 0) > 0,
    };
}

/** Whether a champion is played enough in a role to join a box of it. */
export function playableInRole(dataset: Dataset, role: Role) {
    const pickrate = rolePickrates(dataset);
    return (championKey: string) =>
        pickrate(championKey, role) >= CAPTURE_MIN_PICKRATE;
}

/**
 * The champions a run in this role can start with: the common picks, and
 * among them only those you own when that is known.
 */
export function starterCandidates(
    dataset: Dataset,
    role: Role,
    owned?: Set<string>,
) {
    const pickrate = rolePickrates(dataset);
    return Object.keys(dataset.championData).filter(
        (key) =>
            pickrate(key, role) >= STARTER_MIN_PICKRATE &&
            (!owned || owned.size === 0 || owned.has(key)),
    );
}

/** `count` distinct champions at random. */
export function drawStarters(
    candidates: string[],
    count = STARTER_COUNT,
    random = Math.random,
) {
    const pool = [...candidates];
    for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.slice(0, count);
}

/**
 * The chance a box of `size` grows to `target` champions before it empties,
 * at a given winrate, counting one capture per win and one death per loss.
 * Arenas and dupes are left out: it is the bare walk, to read the stakes.
 */
export function chanceToReach(size: number, target: number, winrate: number) {
    if (size <= 0) return 0;
    if (size >= target) return 1;
    if (winrate <= 0) return 0;
    if (winrate >= 1) return 1;
    if (Math.abs(winrate - 0.5) < 1e-9) return size / target;
    const ratio = (1 - winrate) / winrate;
    return (1 - ratio ** size) / (1 - ratio ** target);
}
