import { Role } from "../models/Role";
import {
    LcuGame,
    LcuTimeline,
    LcuTimelineEvent,
    assignPositions,
} from "../focus/lcu-games";

/**
 * What a game review is built on: every kill, objective and building of the
 * game on one time axis, the team fights they form, the moments worth seeing
 * again, and where everyone stood. Read from the client's game and its
 * timeline; nothing here judges a decision, it only says where to look.
 */

export type Involvement = "kill" | "death" | "assist";

export type ReviewPlayer = {
    id: number;
    teamId: number;
    championKey: string;
    role?: Role;
    name?: string;
};

export type ReviewEvent = {
    /** Seconds into the game. */
    at: number;
    kind: "kill" | "objective" | "building";
    /** For your team: its kill, its objective, or the other team's building. */
    ours: boolean;
    killerId?: number;
    victimId?: number;
    assistIds: number[];
    /** DRAGON, HORDE, RIFTHERALD, BARON_NASHOR, ATAKHAN… */
    monster?: string;
    /** TOWER_BUILDING or INHIBITOR_BUILDING. */
    building?: string;
    mine?: Involvement;
    partner?: Involvement;
};

export type ReviewFight = {
    start: number;
    end: number;
    /** Kills each side took in it. */
    ours: number;
    theirs: number;
    /** Whether you killed, died or assisted in it. */
    withMe: boolean;
};

export type ReviewFlagKind =
    | "untraded-death"
    | "lost-objective"
    | "lost-fight"
    | "gold-swing";

export type ReviewFlag = {
    at: number;
    kind: ReviewFlagKind;
    /** 3 the most worth seeing again. */
    severity: 1 | 2 | 3;
    /** The objective or building lost, for "lost-objective". */
    lost?: string;
    /** Gold lost in the minute, for "gold-swing"; kills, for "lost-fight". */
    amount?: number;
    /** Whether it was your own death that came before it. */
    mine?: boolean;
};

export type PositionFrame = {
    at: number;
    players: { id: number; x: number; y: number }[];
};

export type GameReview = {
    gameId: number;
    /** Milliseconds, when the game started. */
    playedAt: number;
    /** Seconds. */
    duration: number;
    win: boolean;
    myTeam: number;
    me: ReviewPlayer;
    partner?: ReviewPlayer;
    players: ReviewPlayer[];
    events: ReviewEvent[];
    fights: ReviewFight[];
    /** Most worth seeing first, then in game order. */
    flags: ReviewFlag[];
    /** Your team's gold lead, one value a timeline frame (a minute). */
    goldDiff: number[];
    positions: PositionFrame[];
};

/** Kills of your team within this long after a death trade it. */
export const TRADE_SECONDS = 15;
/** Kills this close to each other belong to the same fight. */
export const FIGHT_GAP_SECONDS = 15;
/** Kills it takes to call it a fight rather than a pick. */
export const FIGHT_KILLS = 3;
/** An objective lost this long after your team's deaths is tied to them. */
export const PUNISH_SECONDS = 60;
/** Gold your team falls back in one minute worth seeing again. */
export const SWING_GOLD = 1500;

const seconds = (timestamp?: number) => Math.round((timestamp ?? 0) / 1000);

function involvementOf(e: LcuTimelineEvent, id: number | undefined) {
    if (id === undefined) return undefined;
    if (e.killerId === id) return "kill";
    if (e.victimId === id) return "death";
    if (e.assistingParticipantIds?.includes(id)) return "assist";
    return undefined;
}

export function buildGameReview(
    game: LcuGame,
    timeline: LcuTimeline | undefined,
    myPuuid: string,
    partnerPuuid?: string,
): GameReview | undefined {
    const idOf = (puuid: string | undefined) =>
        puuid === undefined
            ? undefined
            : game.participantIdentities?.find((i) => i.player?.puuid === puuid)
                  ?.participantId;
    const roles = assignPositions(game, timeline);
    const players: ReviewPlayer[] = (game.participants ?? []).flatMap((p) => {
        if (p.participantId === undefined) return [];
        const identity = game.participantIdentities?.find(
            (i) => i.participantId === p.participantId,
        )?.player;
        return [
            {
                id: p.participantId,
                teamId: p.teamId ?? 0,
                championKey: String(p.championId ?? ""),
                role: roles.get(p.participantId),
                name: identity?.gameName ?? identity?.summonerName,
            },
        ];
    });
    const me = players.find((p) => p.id === idOf(myPuuid));
    if (!me) return undefined;
    const partnerId = idOf(partnerPuuid);
    const partner = players.find(
        (p) => p.id === partnerId && p.teamId === me.teamId && p !== me,
    );
    const teamOf = (id: number | undefined) =>
        players.find((p) => p.id === id)?.teamId;
    const myTeam = me.teamId;

    const frames = timeline?.frames ?? [];
    const raw = frames
        .flatMap((f) => f.events ?? [])
        .sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));

    const events: ReviewEvent[] = raw.flatMap((e): ReviewEvent[] => {
        const base = {
            at: seconds(e.timestamp),
            killerId: e.killerId || undefined,
            assistIds: e.assistingParticipantIds ?? [],
        };
        switch (e.type) {
            case "CHAMPION_KILL": {
                const killerTeam = teamOf(e.killerId);
                const ours =
                    killerTeam !== undefined
                        ? killerTeam === myTeam
                        : teamOf(e.victimId) !== myTeam;
                return [
                    {
                        ...base,
                        kind: "kill",
                        ours,
                        victimId: e.victimId,
                        mine: involvementOf(e, me.id),
                        partner: involvementOf(e, partner?.id),
                    },
                ];
            }
            case "ELITE_MONSTER_KILL":
                return [
                    {
                        ...base,
                        kind: "objective",
                        ours: teamOf(e.killerId) === myTeam,
                        monster: e.monsterType,
                        mine: e.killerId === me.id ? "kill" : undefined,
                        partner:
                            partner && e.killerId === partner.id
                                ? "kill"
                                : undefined,
                    },
                ];
            case "BUILDING_KILL":
                return [
                    {
                        ...base,
                        kind: "building",
                        // The event names the team that lost the building
                        ours: e.teamId !== myTeam,
                        building: e.buildingType,
                    },
                ];
            default:
                return [];
        }
    });

    const kills = events.filter((e) => e.kind === "kill");

    const fights: ReviewFight[] = [];
    let cluster: ReviewEvent[] = [];
    const closeCluster = () => {
        if (cluster.length >= FIGHT_KILLS) {
            fights.push({
                start: cluster[0].at,
                end: cluster[cluster.length - 1].at,
                ours: cluster.filter((k) => k.ours).length,
                theirs: cluster.filter((k) => !k.ours).length,
                withMe: cluster.some((k) => k.mine !== undefined),
            });
        }
        cluster = [];
    };
    for (const k of kills) {
        const last = cluster[cluster.length - 1];
        if (last && k.at - last.at > FIGHT_GAP_SECONDS) closeCluster();
        cluster.push(k);
    }
    closeCluster();

    const goldDiff = frames.map((f) =>
        Object.values(f.participantFrames ?? {}).reduce((sum, pf) => {
            const team = teamOf(pf.participantId);
            const gold = pf.totalGold ?? 0;
            return team === myTeam ? sum + gold : sum - gold;
        }, 0),
    );

    const flags: ReviewFlag[] = [];
    const ourDeaths = kills.filter((k) => !k.ours);
    for (const death of kills.filter((k) => k.mine === "death")) {
        const traded = kills.some(
            (k) =>
                k.ours && k.at >= death.at && k.at <= death.at + TRADE_SECONDS,
        );
        if (!traded) {
            flags.push({
                at: death.at,
                kind: "untraded-death",
                severity: 3,
                mine: true,
            });
        }
    }
    for (const lost of events.filter(
        (e) => !e.ours && (e.kind === "objective" || e.kind === "building"),
    )) {
        const before = ourDeaths.filter(
            (d) => d.at <= lost.at && d.at >= lost.at - PUNISH_SECONDS,
        );
        if (!before.length) continue;
        const mine = before.some((d) => d.mine === "death");
        flags.push({
            at: before[0].at,
            kind: "lost-objective",
            severity: mine ? 3 : 2,
            lost: lost.monster ?? lost.building,
            mine,
        });
    }
    for (const fight of fights) {
        const margin = fight.theirs - fight.ours;
        if (fight.withMe && margin >= 2) {
            flags.push({
                at: fight.start,
                kind: "lost-fight",
                severity: 2,
                amount: margin,
            });
        }
    }
    for (let i = 1; i < goldDiff.length; i++) {
        const drop = goldDiff[i - 1] - goldDiff[i];
        if (drop >= SWING_GOLD) {
            flags.push({
                at: seconds(frames[i - 1].timestamp ?? (i - 1) * 60000),
                kind: "gold-swing",
                severity: drop >= 2 * SWING_GOLD ? 3 : 2,
                amount: drop,
            });
        }
    }
    flags.sort((a, b) => b.severity - a.severity || a.at - b.at);

    const positions: PositionFrame[] = frames
        .map((f, i) => ({
            at: seconds(f.timestamp ?? i * 60000),
            players: Object.values(f.participantFrames ?? {}).flatMap((pf) =>
                pf.participantId !== undefined &&
                pf.position?.x !== undefined &&
                pf.position?.y !== undefined
                    ? [
                          {
                              id: pf.participantId,
                              x: pf.position.x,
                              y: pf.position.y,
                          },
                      ]
                    : [],
            ),
        }))
        .filter((f) => f.players.length > 0);

    const meStats = game.participants?.find((p) => p.participantId === me.id);
    return {
        gameId: game.gameId ?? 0,
        playedAt: game.gameCreation ?? 0,
        duration: game.gameDuration ?? 0,
        win: !!meStats?.stats?.win,
        myTeam,
        me,
        partner,
        players,
        events,
        fights,
        flags,
        goldDiff,
        positions,
    };
}

/**
 * Where each player stood at a moment, moving in a straight line between
 * the minutes the timeline records: an estimate, not their real path.
 */
export function positionsAt(review: GameReview, at: number) {
    const frames = review.positions;
    if (!frames.length) return [];
    let next = frames.findIndex((f) => f.at >= at);
    if (next === -1) next = frames.length - 1;
    const after = frames[next];
    const before = frames[Math.max(0, next - 1)];
    const span = after.at - before.at;
    const t = span > 0 ? Math.min(1, Math.max(0, (at - before.at) / span)) : 1;
    return after.players.map((p) => {
        const from = before.players.find((q) => q.id === p.id) ?? p;
        return {
            id: p.id,
            x: from.x + (p.x - from.x) * t,
            y: from.y + (p.y - from.y) * t,
        };
    });
}

/** The moments to step through, in game order: yours, fights, flags. */
export function keyMoments(review: GameReview) {
    const times = new Set<number>();
    for (const e of review.events) {
        if (e.mine === "death" || e.mine === "kill") times.add(e.at);
    }
    for (const f of review.fights) times.add(f.start);
    for (const f of review.flags) times.add(f.at);
    return [...times].sort((a, b) => a - b);
}
