import { Role } from "../models/Role";
import { FocusChampion, lanePartnerRole } from "./focus-analysis";
import { EarlyLane, FOCUS_GAME_VERSION, FocusGame, LaneLead } from "./mastery";

/**
 * The slice of the client's match history the focus needs, in the older match
 * format the client serves. Everything is optional because the client omits
 * fields freely.
 */
export type LcuParticipant = {
    participantId?: number;
    teamId?: number;
    championId?: number;
    spell1Id?: number;
    spell2Id?: number;
    stats?: {
        win?: boolean;
        pentaKills?: number;
        kills?: number;
        deaths?: number;
        assists?: number;
        totalMinionsKilled?: number;
        neutralMinionsKilled?: number;
        goldEarned?: number;
        totalDamageDealtToChampions?: number;
        visionScore?: number;
        visionWardsBoughtInGame?: number;
    };
    timeline?: { lane?: string; role?: string };
};

export type LcuGame = {
    gameId?: number;
    gameCreation?: number;
    /** "16.24.123.4567" */
    gameVersion?: string;
    /** Seconds. */
    gameDuration?: number;
    queueId?: number;
    participants?: LcuParticipant[];
    participantIdentities?: {
        participantId?: number;
        player?: {
            puuid?: string;
            gameName?: string;
            tagLine?: string;
            summonerName?: string;
        };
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
                level?: number;
                minionsKilled?: number;
                jungleMinionsKilled?: number;
                position?: { x?: number; y?: number };
            }
        >;
        events?: LcuTimelineEvent[];
    }[];
};

/** Kills, objectives and buildings, as the timeline lists them. */
export type LcuTimelineEvent = {
    type?: string;
    /** Milliseconds. */
    timestamp?: number;
    /** 0 when no champion got it: an execution, a minion's last hit. */
    killerId?: number;
    victimId?: number;
    assistingParticipantIds?: number[];
    /** DRAGON, HORDE, RIFTHERALD, BARON_NASHOR, ATAKHAN… */
    monsterType?: string;
    /** TOWER_BUILDING or INHIBITOR_BUILDING. */
    buildingType?: string;
    /** Where a kill happened, on the map's grid. */
    position?: { x?: number; y?: number };
    /** For a building: the team it belonged to. */
    teamId?: number;
};

/**
 * Summoner's Rift queues where a lane means something: normal draft, ranked
 * solo, blind, ranked flex, swiftplay and quickplay. ARAM and the modes are
 * exactly the games that inflate Riot's mastery without teaching the lane.
 */
export const RIFT_QUEUES = new Set([400, 420, 430, 440, 480, 490]);

/** A remake is voted from three minutes; it teaches nothing about the lane. */
export const MIN_GAME_SECONDS = 300;

const SMITE = 11;

const minuteOf = (timestamp?: number) => Math.round((timestamp ?? -1) / 60000);

function hasSmite(p: LcuParticipant) {
    return p.spell1Id === SMITE || p.spell2Id === SMITE;
}

/**
 * Positions from where each player actually was, rather than from the labels
 * the client attaches.
 *
 * The labels cannot be trusted: on 24 recent games the client called the top
 * laner "JUNGLE" in 13 of them, next to the real jungler, and mixed up bottom
 * and middle in others. Read from the labels, 61% of the players landed in
 * their champion's main role; read from the map, 82% did, and 94% in a role
 * the champion is played in at least a tenth of the time — the rest being the
 * genuine off-role picks solo queue is full of.
 *
 * Per team: the jungler is whoever took Smite, then the four others are
 * ordered along the map's diagonal over minutes 2 to 10, before roaming
 * starts. Top lane runs along the top-left edge and bottom lane along the
 * bottom-right, on either side, so the furthest above the diagonal is top,
 * the next is middle, and the two below share bottom — the support being the
 * one with fewer creeps. Every team gets each role exactly once.
 */
function positionsFromMap(
    game: LcuGame,
    timeline: LcuTimeline,
): Map<number, Role> | undefined {
    const frames = timeline.frames ?? [];
    const early = frames.filter((f) => {
        const minute = minuteOf(f.timestamp);
        return minute >= 2 && minute <= 10;
    });
    if (early.length === 0) return undefined;
    const at10 =
        frames.find((f) => minuteOf(f.timestamp) === 10) ??
        early[early.length - 1];

    const positions = new Map<number, Role>();
    for (const team of new Set(
        (game.participants ?? []).map((p) => p.teamId),
    )) {
        const players = (game.participants ?? [])
            .filter((p) => p.teamId === team && p.participantId !== undefined)
            .map((p) => {
                const id = String(p.participantId);
                const seen = early
                    .map((f) => f.participantFrames?.[id]?.position)
                    .filter(
                        (pos): pos is { x: number; y: number } =>
                            pos?.x !== undefined && pos?.y !== undefined,
                    );
                const frame = at10.participantFrames?.[id];
                return {
                    id: p.participantId!,
                    smite: hasSmite(p),
                    // Above the diagonal is positive: towards the top lane
                    side: seen.length
                        ? seen.reduce((sum, pos) => sum + pos.y - pos.x, 0) /
                          seen.length
                        : 0,
                    creeps: frame?.minionsKilled ?? 0,
                    camps: frame?.jungleMinionsKilled ?? 0,
                };
            });
        if (players.length !== 5) return undefined;

        const smiters = players.filter((p) => p.smite);
        const jungler =
            smiters.length === 1
                ? smiters[0]
                : [...players].sort((a, b) => b.camps - a.camps)[0];
        const [top, middle, laneA, laneB] = players
            .filter((p) => p !== jungler)
            .sort((a, b) => b.side - a.side);
        const [carry, support] =
            laneA.creeps >= laneB.creeps ? [laneA, laneB] : [laneB, laneA];

        positions.set(jungler.id, Role.Jungle);
        positions.set(top.id, Role.Top);
        positions.set(middle.id, Role.Middle);
        positions.set(carry.id, Role.Bottom);
        positions.set(support.id, Role.Support);
    }
    return positions;
}

/** Positions seen in minutes 2 to 10 below which a lane is not told. */
const MIN_SEEN = 3;
/** On the map's grid, 15,000 wide: closer than this, two lanes look alike. */
const MIN_LANE_GAP = 1000;
/** Creeps at 10 minutes that tell the carry from the support. */
const MIN_CREEP_GAP = 10;

/**
 * One player's role, only when the game shows it: Smite when nobody else of
 * the team has it, else the map. Unlike `assignPositions` it never guesses,
 * neither from the client's labels nor from a map with holes: for records
 * where a game left out costs less than one put in the wrong role.
 */
export function certainRole(
    game: LcuGame,
    timeline: LcuTimeline | undefined,
    participantId: number,
): Role | undefined {
    const me = game.participants?.find(
        (p) => p.participantId === participantId,
    );
    if (!me) return undefined;
    const team = game.participants!.filter((p) => p.teamId === me.teamId);
    // A list only shows the player it was asked for: no telling who else has
    // Smite, so nothing is told before the full game
    const smiters = team.filter(hasSmite);
    if (team.length !== 5 || smiters.length !== 1) return undefined;
    if (hasSmite(me)) return Role.Jungle;
    if (!timeline) return undefined;

    const frames = timeline.frames ?? [];
    const early = frames.filter((f) => {
        const minute = minuteOf(f.timestamp);
        return minute >= 2 && minute <= 10;
    });
    const at10 = early.findLast((f) => minuteOf(f.timestamp) >= 8);
    const laners: { id?: number; side: number; creeps?: number }[] = [];
    for (const p of team) {
        if (p === smiters[0]) continue;
        const id = String(p.participantId);
        const sides = early.flatMap((f) => {
            const { x, y } = f.participantFrames?.[id]?.position ?? {};
            return Number.isFinite(x) && Number.isFinite(y) ? [y! - x!] : [];
        });
        if (sides.length < MIN_SEEN) return undefined;
        laners.push({
            id: p.participantId,
            side: sides.reduce((a, b) => a + b, 0) / sides.length,
            creeps: at10?.participantFrames?.[id]?.minionsKilled,
        });
    }
    laners.sort((a, b) => b.side - a.side);
    const at = laners.findIndex((p) => p.id === participantId);
    const apart = (i: number) =>
        laners[i].side - laners[i + 1].side >= MIN_LANE_GAP;
    if (at === 0) return apart(0) ? Role.Top : undefined;
    if (!apart(1)) return undefined;
    if (at === 1) return apart(0) ? Role.Middle : undefined;
    const mine = laners[at].creeps;
    const other = laners[at === 2 ? 3 : 2].creeps;
    if (mine === undefined || other === undefined) return undefined;
    if (Math.abs(mine - other) < MIN_CREEP_GAP) return undefined;
    return mine > other ? Role.Bottom : Role.Support;
}

/**
 * The client's own labels, for a game without a timeline. Smite overrides
 * them, and a "JUNGLE" without Smite is read as top, which is what the client
 * meant every time it happened in the games measured.
 */
function positionFromLabels(p: LcuParticipant): Role | undefined {
    if (hasSmite(p)) return Role.Jungle;

    const role = p.timeline?.role;
    switch (p.timeline?.lane) {
        case "TOP":
        case "JUNGLE":
            return Role.Top;
        case "MIDDLE":
        case "MID":
            return Role.Middle;
        case "BOTTOM":
        case "BOT":
            if (role === "DUO_CARRY" || role === "CARRY") return Role.Bottom;
            if (role === "DUO_SUPPORT" || role === "SUPPORT") {
                return Role.Support;
            }
    }
    return undefined;
}

export function assignPositions(
    game: LcuGame,
    timeline: LcuTimeline | undefined,
): Map<number, Role> {
    const fromMap = timeline ? positionsFromMap(game, timeline) : undefined;
    if (fromMap) return fromMap;

    const positions = new Map<number, Role>();
    for (const p of game.participants ?? []) {
        const role = positionFromLabels(p);
        if (p.participantId !== undefined && role !== undefined) {
            positions.set(p.participantId, role);
        }
    }
    return positions;
}

export function findMe(game: LcuGame, puuid: string) {
    const id = game.participantIdentities?.find(
        (identity) => identity.player?.puuid === puuid,
    )?.participantId;
    if (id === undefined) return undefined;
    return game.participants?.find((p) => p.participantId === id);
}

/**
 * Games from a history page that may belong to the focus and have not been
 * logged yet. The history only says which champion you played; whether it was
 * in the focus role takes the full game, fetched afterwards.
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
                (game.gameDuration ?? MIN_GAME_SECONDS) >= MIN_GAME_SECONDS &&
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
    const frame = timeline?.frames?.find((f) => minuteOf(f.timestamp) === 15);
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

const EARLY_MS = 15 * 60 * 1000;

/** Deaths and takedowns before 15 minutes, from the timeline's kills. */
function earlyLane(
    timeline: LcuTimeline | undefined,
    meId: number,
): EarlyLane | undefined {
    if (!timeline?.frames?.length) return undefined;

    const kills = timeline.frames
        .flatMap((f) => f.events ?? [])
        .filter(
            (e) => e.type === "CHAMPION_KILL" && (e.timestamp ?? 0) < EARLY_MS,
        );
    return {
        deaths: kills.filter((e) => e.victimId === meId).length,
        takedowns: kills.filter(
            (e) =>
                e.killerId === meId ||
                (e.assistingParticipantIds ?? []).includes(meId),
        ).length,
    };
}

/**
 * One full game turned into a focus game, against whoever held the same
 * position on the other team. In the bottom lane, the other two players of
 * the lane are recorded too: the enemy in the other bottom role, and your
 * partner.
 *
 * Returns undefined when the game is not the focus: another champion, or the
 * focus champion played in another role. A position that cannot be told at
 * all — no timeline and no usable label — is given the benefit of the doubt:
 * the game counts toward volume, without an opponent.
 */
export function parseFocusGame(
    game: LcuGame,
    timeline: LcuTimeline | undefined,
    puuid: string,
    focus: FocusChampion,
): FocusGame | undefined {
    const me = findMe(game, puuid);
    if (!me) return undefined;
    return focusGameOf(game, timeline, me, focus);
}

/**
 * A game logged by an older version, read again for the fields added since.
 * The account it was played on may not be the one logged in now, so the
 * player is found by champion rather than by account: in a blind pick both
 * teams can play it, and the result tells the two apart.
 *
 * Returns undefined when the player cannot be told, or no longer reads as
 * the focus.
 */
export function reparseFocusGame(
    previous: FocusGame,
    game: LcuGame,
    timeline: LcuTimeline | undefined,
): FocusGame | undefined {
    const players = (game.participants ?? []).filter(
        (p) => String(p.championId) === previous.championKey,
    );
    const me =
        players.length > 1
            ? players.find((p) => (p.stats?.win ?? false) === previous.win)
            : players[0];
    if (!me) return undefined;

    const parsed = focusGameOf(game, timeline, me, previous);
    // The champion read back is only trusted where it agrees on the lane
    if (!parsed || parsed.opponentKey !== previous.opponentKey)
        return undefined;
    // A timeline the client failed to give back must not erase the lane read
    // from it before
    return {
        ...parsed,
        at15: parsed.at15 ?? previous.at15,
        early: parsed.early ?? previous.early,
    };
}

function focusGameOf(
    game: LcuGame,
    timeline: LcuTimeline | undefined,
    me: LcuParticipant,
    focus: FocusChampion,
): FocusGame | undefined {
    if (me.participantId === undefined) return undefined;
    if (String(me.championId) !== focus.championKey) return undefined;

    const positions = assignPositions(game, timeline);
    const myRole = positions.get(me.participantId);
    if (myRole !== undefined && myRole !== focus.role) return undefined;

    /** The one player of a side in a position, or undefined if not exactly one. */
    const holder = (enemy: boolean, role: Role | undefined) => {
        if (role === undefined) return undefined;
        const found = (game.participants ?? []).filter(
            (p) =>
                p !== me &&
                (p.teamId !== me.teamId) === enemy &&
                p.participantId !== undefined &&
                positions.get(p.participantId) === role,
        );
        return found.length === 1 ? found[0] : undefined;
    };
    const keyOf = (p: LcuParticipant | undefined) =>
        p?.championId !== undefined ? String(p.championId) : undefined;

    const opponent = holder(true, focus.role);
    const otherBottomRole = lanePartnerRole(focus.role);

    return {
        gameId: game.gameId!,
        championKey: focus.championKey,
        role: focus.role,
        playedAt: game.gameCreation ?? 0,
        win: me.stats?.win ?? false,
        opponentKey: keyOf(opponent),
        laneMateKey: keyOf(holder(true, otherBottomRole)),
        partnerKey: keyOf(holder(false, otherBottomRole)),
        at15:
            opponent?.participantId !== undefined
                ? leadAt15(timeline, me.participantId, opponent.participantId)
                : undefined,
        early: earlyLane(timeline, me.participantId),
        version: FOCUS_GAME_VERSION,
    };
}

/** Past this long after a game, a timeline still missing will not come. */
export const TIMELINE_WAIT_MS = 10 * 60_000;

/**
 * Whether a game just ended without its timeline yet: read now, it would be
 * kept for good without its lane figures and with guessed positions.
 */
export function awaitsTimeline(
    game: LcuGame,
    timeline: LcuTimeline | undefined | null,
    now = Date.now(),
) {
    if (timeline || game.gameCreation === undefined) return false;
    const endedAt = game.gameCreation + (game.gameDuration ?? 0) * 1000;
    return now - endedAt < TIMELINE_WAIT_MS;
}
