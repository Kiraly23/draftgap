import { Dataset } from "../models/dataset/Dataset";
import { Role, ROLES } from "../models/Role";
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
 * champion for good and a win captures an enemy.
 *
 * With one capture per win and one death per loss, the box size is a random
 * walk: at a 50% winrate, three starters reach ten champions before the box
 * empties 30% of the time (gambler's ruin, N/K). Arenas give back a champion
 * every few wins so a run does not end on its first bad streak.
 *
 * Two modes:
 * - by role: every place in the box is a champion for one role, and a win
 *   captures your lane opponent for the role you played. A run can span
 *   several roles, each with its own starters.
 * - hardcore: champions have no role, you play them in whatever position the
 *   game gives you, and a win captures one of the five enemies at random.
 */

/** Wins between two arenas; each arena earns one revive. */
export const WINS_PER_ARENA = 5;

/** Starters per role, or in all for a hardcore run. */
export const STARTER_COUNT = 3;

/**
 * Share of a role's games a champion needs to be drawn as a starter: the
 * common picks, so a run starts on champions really played there.
 */
export const STARTER_MIN_PICKRATE = 0.01;

/**
 * Share of a role's games a champion needs to be captured for that role.
 * Lower than for starters: Seraphine or Senna bottom count, a support nobody
 * plays there does not.
 */
export const CAPTURE_MIN_PICKRATE = 0.005;

export type NuzlockeMode = "lane" | "hardcore";

/** A place in the box: a champion, and in a run by role the role it is for. */
export type BoxSlot = { championKey: string; role?: Role };

export const slotKey = (slot: BoxSlot) =>
    slot.role === undefined
        ? slot.championKey
        : `${slot.championKey}:${slot.role}`;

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
    /**
     * Every enemy champion, positions read or not: what a hardcore win
     * draws from. Absent on games read before hardcore existed.
     */
    enemyTeam?: string[];
    pentaKill: boolean;
};

/** What you do by hand: spend a revive or a free capture, or fix the box. */
export type NuzlockeAction = {
    type: "revive" | "capture" | "kill";
    championKey: string;
    /** The role of the place, in a run by role. */
    role?: Role;
    at: number;
};

export type NuzlockeRun = {
    startedAt: number;
    mode: NuzlockeMode;
    /** The roles of a run by role; empty in hardcore. */
    roles: Role[];
    starters: BoxSlot[];
    actions: NuzlockeAction[];
    /** Games left out by hand: a misread game, or one you were autofilled in. */
    ignoredGames: number[];
    /** By slot key. */
    nicknames: Record<string, string>;
    /** Restrict your suggestions in the draft table to your living champions. */
    onlyBox: boolean;
};

export type BoxOrigin = "starter" | "capture" | "shiny" | "manual";

export type BoxChampion = BoxSlot & {
    key: string;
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
    /** No enemy could be read from the game. */
    | "unknown"
    /** Already in the box or the graveyard, and so was the fallback. */
    | "dupe"
    /** Not played in that role, nor the fallback. */
    | "offrole";

/** Why a game did not count. */
export type OutsideReason =
    /** The champion is not alive in the box. */
    | "absent"
    /** It is, but for another role than the one played. */
    | "offrole";

export type JournalEntry =
    | {
          kind: "win";
          at: number;
          game: NuzlockeGame;
          slot: BoxSlot;
          capture?: BoxSlot;
          missed?: MissedCapture;
          /** The arena this win completed. */
          arena?: number;
      }
    | {
          kind: "loss";
          at: number;
          game: NuzlockeGame;
          slot: BoxSlot;
          killedBy?: string;
      }
    /** Played with a champion not alive in the box, or off its role. */
    | {
          kind: "outside";
          at: number;
          game: NuzlockeGame;
          reason: OutsideReason;
      }
    | { kind: "ignored"; at: number; game: NuzlockeGame }
    /** `spent`: paid with a revive or a free capture, otherwise by hand. */
    | { kind: "revive"; at: number; slot: BoxSlot; spent: boolean }
    | { kind: "capture"; at: number; slot: BoxSlot; spent: boolean }
    | { kind: "kill"; at: number; slot: BoxSlot };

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

/** A small seeded generator, so a game always draws the same encounter. */
function seededRandom(seed: number) {
    let state = (seed % 0x100000000) >>> 0 || 1;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
    };
}

/**
 * The enemies of a game in the order a hardcore win meets them: shuffled by
 * the game's id, so a replay always captures the same one.
 */
export function encounterOrder(game: NuzlockeGame) {
    const pool = [
        ...new Set(
            game.enemyTeam?.length
                ? game.enemyTeam
                : Object.values(game.enemies).filter(
                      (key): key is string => key !== undefined,
                  ),
        ),
    ].sort();
    return drawStarters(pool, pool.length, seededRandom(game.gameId));
}

/** A run's place for a champion: no role in hardcore. */
function slotFor(hardcore: boolean, championKey: string, role?: Role): BoxSlot {
    return hardcore ? { championKey } : { championKey, role };
}

/** The box place a game is played with, or why it does not count. */
function placeIn(
    hardcore: boolean,
    alive: Map<string, BoxChampion>,
    game: Pick<NuzlockeGame, "championKey" | "role">,
): BoxChampion | OutsideReason {
    if (hardcore) return alive.get(game.championKey) ?? "absent";

    const held = [...alive.values()].filter(
        (c) => c.championKey === game.championKey,
    );
    if (held.length === 0) return "absent";
    if (game.role === undefined) return held[0];
    return held.find((c) => c.role === game.role) ?? "offrole";
}

/**
 * What a win captures, or why it captures nothing. `role` is the position
 * played; `seen` tells a place already in the box or the graveyard.
 */
function winCapture(
    hardcore: boolean,
    game: NuzlockeGame,
    role: Role | undefined,
    seen: (slot: BoxSlot) => boolean,
    canPlay: (championKey: string, role: Role) => boolean,
): { capture?: BoxSlot; missed?: MissedCapture } {
    if (hardcore) {
        const order = encounterOrder(game);
        const key = order.find((c) => !seen(slotFor(true, c)));
        if (key) return { capture: slotFor(true, key) };
        return { missed: order.length ? "dupe" : "unknown" };
    }

    const opponent = role !== undefined ? game.enemies[role] : undefined;
    const partnerRole = role !== undefined ? lanePartnerRole(role) : undefined;
    const fallback =
        partnerRole !== undefined ? game.enemies[partnerRole] : undefined;
    const key = [opponent, fallback].find(
        (c): c is string =>
            c !== undefined &&
            role !== undefined &&
            !seen(slotFor(false, c, role)) &&
            canPlay(c, role),
    );
    if (key) return { capture: slotFor(false, key, role) };
    if (opponent === undefined) return { missed: "unknown" };
    return {
        missed: seen(slotFor(false, opponent, role)) ? "dupe" : "offrole",
    };
}

/**
 * Replays the run from its starters through every game and action in time
 * order. Nothing is stored but the inputs, so ignoring a misread game or
 * undoing an action gives the box it would have been.
 *
 * `canPlay` says whether a champion is played in a role; a hardcore run
 * does not ask.
 */
export function replayRun(
    run: NuzlockeRun,
    games: NuzlockeGame[],
    canPlay: (championKey: string, role: Role) => boolean,
): NuzlockeState {
    const hardcore = run.mode === "hardcore";
    const alive = new Map<string, BoxChampion>();
    const dead = new Map<string, BoxChampion>();
    const journal: JournalEntry[] = [];
    let wins = 0;
    let losses = 0;
    let arenas = 0;
    let revives = 0;
    let freeCaptures = 0;

    const slotOf = (championKey: string, role?: Role) =>
        slotFor(hardcore, championKey, role);

    const join = (slot: BoxSlot, origin: BoxOrigin, at: number) => {
        const key = slotKey(slot);
        alive.set(key, {
            ...slot,
            key,
            origin,
            joinedAt: at,
            wins: 0,
            losses: 0,
        });
    };

    for (const starter of run.starters) {
        join(
            slotOf(starter.championKey, starter.role),
            "starter",
            run.startedAt,
        );
    }
    let peak = alive.size;

    const seen = (slot: BoxSlot) =>
        alive.has(slotKey(slot)) || dead.has(slotKey(slot));
    const ignored = new Set(run.ignoredGames);

    const placeOf = (game: NuzlockeGame) => placeIn(hardcore, alive, game);

    const events = [
        ...games
            .filter((game) => game.playedAt >= run.startedAt)
            .map((game) => ({ at: game.playedAt, game, order: 0 })),
        ...run.actions.map((action) => ({ at: action.at, action, order: 1 })),
    ].sort((a, b) => a.at - b.at || a.order - b.order);

    for (const event of events) {
        if ("game" in event) {
            const { game } = event;

            if (ignored.has(game.gameId)) {
                journal.push({ kind: "ignored", at: game.playedAt, game });
                continue;
            }
            const place = placeOf(game);
            if (typeof place === "string") {
                journal.push({
                    kind: "outside",
                    at: game.playedAt,
                    game,
                    reason: place,
                });
                continue;
            }

            if (game.pentaKill) freeCaptures++;
            // The position you were in: the place's own role when the game
            // could not tell
            const role = game.role ?? place.role;
            const opponent =
                role !== undefined ? game.enemies[role] : undefined;
            const slot: BoxSlot = {
                championKey: place.championKey,
                role: place.role,
            };

            if (game.win) {
                wins++;
                place.wins++;

                const { capture, missed } = winCapture(
                    hardcore,
                    game,
                    role,
                    seen,
                    canPlay,
                );

                if (capture) join(capture, "capture", game.playedAt);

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
                    slot,
                    capture,
                    missed,
                    arena,
                });
            } else {
                losses++;
                place.losses++;
                place.diedAt = game.playedAt;
                place.killedBy = opponent;
                alive.delete(place.key);
                dead.set(place.key, place);
                journal.push({
                    kind: "loss",
                    at: game.playedAt,
                    game,
                    slot,
                    killedBy: opponent,
                });
            }
        } else {
            const { action } = event;
            const slot = slotOf(action.championKey, action.role);
            const key = slotKey(slot);

            if (action.type === "revive") {
                const champion = dead.get(key);
                if (!champion) continue;
                const spent = revives > 0;
                if (spent) revives--;
                dead.delete(key);
                champion.diedAt = undefined;
                champion.killedBy = undefined;
                alive.set(key, champion);
                journal.push({ kind: "revive", at: action.at, slot, spent });
            } else if (action.type === "capture") {
                if (seen(slot)) continue;
                if (!hardcore && slot.role === undefined) continue;
                const spent = freeCaptures > 0;
                if (spent) freeCaptures--;
                join(slot, spent ? "shiny" : "manual", action.at);
                journal.push({ kind: "capture", at: action.at, slot, spent });
            } else {
                const champion = alive.get(key);
                if (!champion) continue;
                champion.diedAt = action.at;
                alive.delete(key);
                dead.set(key, champion);
                journal.push({ kind: "kill", at: action.at, slot });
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

const isRole = (value: unknown): value is Role => ROLES.includes(value as Role);

/** Champion keys are Riot's numeric ids. */
const isChampionKey = (value: unknown): value is string =>
    typeof value === "string" && /^\d{1,6}$/.test(value);

const isTime = (value: unknown): value is number =>
    typeof value === "number" && Number.isFinite(value) && value >= 0;

export type NuzlockeStake =
    | { kind: "outside"; reason: OutsideReason }
    | {
          kind: "stake";
          /** The box place the game is played with: a loss kills it. */
          place: BoxChampion;
          /** What a win captures, with the positions known so far. */
          capture?: BoxSlot;
          missed?: MissedCapture;
          /** A win opens an arena, and a revive with it. */
          arena: boolean;
      };

/**
 * What a game being played puts at stake as the run stands: the box place a
 * loss kills and the champion a win captures, by the same rules as the
 * replay. The positions are those known at loading; the replay reads them
 * from the timeline after the game, so a lane swap can change the capture.
 * Undefined for a wiped run.
 */
export function nuzlockeStake(
    run: NuzlockeRun,
    state: NuzlockeState,
    game: NuzlockeGame,
    canPlay: (championKey: string, role: Role) => boolean,
): NuzlockeStake | undefined {
    if (state.wiped) return undefined;
    const hardcore = run.mode === "hardcore";
    const alive = new Map(state.box.map((c) => [c.key, c]));
    const dead = new Set(state.graveyard.map((c) => c.key));

    const place = placeIn(hardcore, alive, game);
    if (typeof place === "string") return { kind: "outside", reason: place };

    const seen = (slot: BoxSlot) =>
        alive.has(slotKey(slot)) || dead.has(slotKey(slot));
    return {
        kind: "stake",
        place,
        ...winCapture(hardcore, game, game.role ?? place.role, seen, canPlay),
        arena: (state.wins + 1) % WINS_PER_ARENA === 0,
    };
}

/**
 * A run as stored or shared, checked field by field and brought to the
 * current shape. Runs from before several roles existed had one `role` and
 * plain champion keys as starters, nicknames and actions. Returns undefined
 * for anything that is not a run.
 */
export function normalizeRun(raw: unknown): NuzlockeRun | undefined {
    if (typeof raw !== "object" || raw === null) return undefined;
    const r = raw as Record<string, unknown>;
    if (!isTime(r.startedAt)) return undefined;

    const mode: NuzlockeMode = r.mode === "hardcore" ? "hardcore" : "lane";
    const roles =
        mode === "hardcore"
            ? []
            : Array.isArray(r.roles)
              ? [...new Set(r.roles.filter(isRole))]
              : isRole(r.role)
                ? [r.role]
                : [];
    if (mode === "lane" && roles.length === 0) return undefined;
    // What a place without a role meant before a run could have several
    const legacyRole = mode === "lane" ? roles[0] : undefined;

    const toSlot = (value: unknown): BoxSlot | undefined => {
        if (isChampionKey(value)) {
            return { championKey: value, role: legacyRole };
        }
        if (typeof value !== "object" || value === null) return undefined;
        const v = value as Record<string, unknown>;
        if (!isChampionKey(v.championKey)) return undefined;
        if (mode === "hardcore") return { championKey: v.championKey };
        const role = isRole(v.role) ? v.role : legacyRole;
        return roles.includes(role!)
            ? { championKey: v.championKey, role }
            : undefined;
    };

    const starters = (Array.isArray(r.starters) ? r.starters : [])
        .slice(0, 50)
        .map(toSlot)
        .filter((s): s is BoxSlot => s !== undefined);
    if (starters.length === 0) return undefined;

    const actions = (Array.isArray(r.actions) ? r.actions : [])
        .slice(0, 1000)
        .flatMap((value): NuzlockeAction[] => {
            if (typeof value !== "object" || value === null) return [];
            const a = value as Record<string, unknown>;
            if (
                a.type !== "revive" &&
                a.type !== "capture" &&
                a.type !== "kill"
            )
                return [];
            const slot = toSlot(a);
            if (!slot || !isTime(a.at)) return [];
            return [{ type: a.type, ...slot, at: a.at }];
        });

    const ignoredGames = (
        Array.isArray(r.ignoredGames) ? r.ignoredGames : []
    ).filter((id): id is number => isTime(id));

    const nicknames: Record<string, string> = {};
    if (typeof r.nicknames === "object" && r.nicknames !== null) {
        for (const [key, value] of Object.entries(r.nicknames)) {
            if (typeof value !== "string" || !value.trim()) continue;
            const [championKey, role] = key.split(":");
            const slot = toSlot(
                role === undefined
                    ? championKey
                    : { championKey, role: Number(role) },
            );
            if (slot) nicknames[slotKey(slot)] = value.trim().slice(0, 40);
        }
    }

    return {
        startedAt: r.startedAt,
        mode,
        roles,
        starters,
        actions,
        ignoredGames,
        nicknames,
        onlyBox: r.onlyBox !== false,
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
 * enemies, by position where it could be read. A position two enemies were
 * both read in is left out rather than guessed.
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
    const enemyTeam: string[] = [];
    for (const p of game.participants ?? []) {
        if (p.teamId === me.teamId) continue;
        if (p.participantId === undefined || p.championId === undefined) {
            continue;
        }
        enemyTeam.push(String(p.championId));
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
        enemyTeam,
        pentaKill: (me.stats?.pentaKills ?? 0) > 0,
    };
}

/** Whether a champion is played enough in a role to be captured for it. */
export function playableInRoles(dataset: Dataset) {
    const pickrate = rolePickrates(dataset);
    return (championKey: string, role: Role) =>
        pickrate(championKey, role) >= CAPTURE_MIN_PICKRATE;
}

/**
 * The champions a run can start with in a role: the common picks, and among
 * them only those you own when that is known.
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
 * The starters of a new run: three per role, a champion drawn for one role
 * not drawn again for another; in hardcore, three among every champion.
 */
export function drawRunStarters(
    dataset: Dataset,
    mode: NuzlockeMode,
    roles: Role[],
    owned?: Set<string>,
    random = Math.random,
    /** Starters drawn before, kept for the roles they are still in. */
    keep: BoxSlot[] = [],
): BoxSlot[] {
    if (mode === "hardcore") {
        const all = Object.keys(dataset.championData).filter(
            (key) => !owned || owned.size === 0 || owned.has(key),
        );
        return drawStarters(all, STARTER_COUNT, random).map((championKey) => ({
            championKey,
        }));
    }

    const kept = keep.filter(
        (s) => s.role !== undefined && roles.includes(s.role),
    );
    const taken = new Set(kept.map((s) => s.championKey));
    return roles.flatMap((role) => {
        const mine = kept.filter((s) => s.role === role);
        if (mine.length > 0) return mine;
        const drawn = drawStarters(
            starterCandidates(dataset, role, owned).filter(
                (key) => !taken.has(key),
            ),
            STARTER_COUNT,
            random,
        );
        drawn.forEach((key) => taken.add(key));
        return drawn.map((championKey) => ({ championKey, role }));
    });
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
