import { Role } from "../models/Role";
import {
    LcuGame,
    LcuTimeline,
    LcuTimelineEvent,
    assignPositions,
} from "../focus/lcu-games";
import { reviewSignals } from "./review-signals";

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
    | "duo-death"
    | "lost-objective"
    | "lost-fight"
    | "gold-swing"
    // Signals: places to look, read from levels and positions
    | "objective-level-gap"
    | "jungle-away"
    | "death-alone";

export type ReviewFlag = {
    at: number;
    kind: ReviewFlagKind;
    /** 3 the most worth seeing again. */
    severity: 1 | 2 | 3;
    /** The objective or building lost, for "lost-objective". */
    lost?: string;
    /** Gold lost in the minute, for "gold-swing"; kills, for "lost-fight". */
    amount?: number;
    /** Whether it was your own death that came before it; for a signal,
     * whether it is about you rather than your jungler or your duo. */
    mine?: boolean;
    /** Your jungler's level and theirs, for "objective-level-gap". */
    levels?: [number, number];
};

/** A part of the map, and for jungles and bases, whose side it is. */
export type MapPlace = {
    area: "top" | "mid" | "bot" | "river" | "jungle" | "base";
    side?: "ours" | "theirs";
};

/** Where the other one of the duo was when one of you died. */
export type DuoWhere =
    | { state: "with" }
    | { state: "dead" }
    | { state: "far"; place: MapPlace };

/** What your team lost soon after a death, and how many seconds after. */
export type DeathCost = { thing: string; after: number };

/** One death of yours or your duo's, with what the game says about it. */
export type DeathRead = {
    at: number;
    who: "me" | "partner";
    victimId: number;
    /** The enemies who killed or helped. */
    enemies: number[];
    /** Their jungler took part, before the lanes broke up. */
    gank: boolean;
    place?: MapPlace;
    /** Where on the map, in its units: the kill's, or the victim's estimate. */
    spot?: { x: number; y: number };
    /** Whether it was in the lane of the one who died. */
    inOwnLane: boolean;
    duo?: DuoWhere;
    /** The enemy in the same role. */
    opponentId?: number;
    /** Level and gold against them, at the minute before. */
    levelDiff?: number;
    goldDiff?: number;
    traded: boolean;
    cost?: DeathCost;
};

/** You and your duo dying within seconds of each other. */
export type DuoDeath = {
    at: number;
    traded: boolean;
    cost?: DeathCost;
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
    /** Yours and your duo's, in game order. */
    deaths: DeathRead[];
    duoDeaths: DuoDeath[];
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
/** You and your duo dying this close together count as dying together. */
export const DUO_SECONDS = 10;
/** Before this, a death with their jungler in it is a gank. */
export const GANK_UNTIL_SECONDS = 14 * 60;
/** Farther apart than this, your duo could not help. */
export const FAR_UNITS = 3000;

/** Experience it takes to reach each level, from level 1. */
const LEVEL_XP = [
    0, 280, 660, 1140, 1720, 2400, 3180, 4060, 5040, 6120, 7300, 8580, 9960,
    11440, 13020, 14700, 16480, 18360,
];
const levelOf = (xp: number) => LEVEL_XP.filter((t) => t <= xp).length;

/**
 * The part of the map a point is in. Blue's base is bottom left, red's top
 * right; the river runs from top left to bottom right and mid lane across it.
 */
export function placeOf(x: number, y: number, myTeam: number): MapPlace {
    const blueSide = x + y < 14800;
    const side = (blue: boolean) =>
        blue === (myTeam === 100) ? ("ours" as const) : ("theirs" as const);
    if (x < 2600 && y < 2600) return { area: "base", side: side(true) };
    if (x > 12200 && y > 12200) return { area: "base", side: side(false) };
    if (x < 2000 || y > 12800) return { area: "top" };
    if (y < 2000 || x > 12800) return { area: "bot" };
    if (Math.abs(x - y) < 1200) return { area: "mid" };
    if (Math.abs(x + y - 14800) < 1500) return { area: "river" };
    return { area: "jungle", side: side(blueSide) };
}

const LANE_OF: Partial<Record<Role, MapPlace["area"]>> = {
    [Role.Top]: "top",
    [Role.Middle]: "mid",
    [Role.Bottom]: "bot",
    [Role.Support]: "bot",
};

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

    const positionAt = (id: number, at: number) => {
        const review = { positions } as GameReview;
        return positionsAt(review, at).find((p) => p.id === id);
    };
    const frameBefore = (at: number) =>
        frames[Math.min(frames.length - 1, Math.floor(at / 60))]
            ?.participantFrames;
    const costAfter = (at: number) => {
        const lost = events.find(
            (e) =>
                !e.ours &&
                (e.kind === "objective" || e.kind === "building") &&
                e.at >= at &&
                e.at <= at + PUNISH_SECONDS,
        );
        const thing = lost?.monster ?? lost?.building;
        return lost && thing ? { thing, after: lost.at - at } : undefined;
    };
    const tradedAfter = (from: number, to: number) =>
        kills.some((k) => k.ours && k.at >= from && k.at <= to + TRADE_SECONDS);
    const enemyJungler = players.find(
        (p) => p.teamId !== myTeam && p.role === Role.Jungle,
    );

    const deaths: DeathRead[] = raw.flatMap((e): DeathRead[] => {
        if (e.type !== "CHAMPION_KILL") return [];
        const who =
            e.victimId === me.id
                ? "me"
                : partner && e.victimId === partner.id
                  ? "partner"
                  : undefined;
        if (!who) return [];
        const victim = who === "me" ? me : partner!;
        const other = who === "me" ? partner : me;
        const at = seconds(e.timestamp);
        const enemies = [e.killerId, ...(e.assistingParticipantIds ?? [])]
            .filter((id): id is number => !!id && teamOf(id) !== myTeam)
            .filter((id, i, all) => all.indexOf(id) === i);

        const spot =
            e.position?.x !== undefined && e.position?.y !== undefined
                ? { x: e.position.x, y: e.position.y }
                : positionAt(victim.id, at);
        const place = spot ? placeOf(spot.x, spot.y, myTeam) : undefined;
        const lane =
            victim.role !== undefined ? LANE_OF[victim.role] : undefined;

        let duo: DuoWhere | undefined;
        if (other) {
            const otherDied = kills.some(
                (k) => k.victimId === other.id && k.at < at && k.at >= at - 30,
            );
            const otherInIt = kills.some(
                (k) =>
                    Math.abs(k.at - at) <= DUO_SECONDS &&
                    (k.killerId === other.id ||
                        k.victimId === other.id ||
                        k.assistIds.includes(other.id)),
            );
            const there = positionAt(other.id, at);
            const distance =
                there && spot
                    ? Math.hypot(there.x - spot.x, there.y - spot.y)
                    : undefined;
            if (otherDied) duo = { state: "dead" };
            else if (
                otherInIt ||
                (distance !== undefined && distance < FAR_UNITS)
            )
                duo = { state: "with" };
            else if (there)
                duo = {
                    state: "far",
                    place: placeOf(there.x, there.y, myTeam),
                };
        }

        const opponent = players.find(
            (p) =>
                p.teamId !== myTeam &&
                p.role !== undefined &&
                p.role === victim.role,
        );
        const before = frameBefore(at);
        const mine = before?.[String(victim.id)];
        const theirs = opponent ? before?.[String(opponent.id)] : undefined;
        const level = (f: typeof mine) =>
            f?.level ?? (f?.xp !== undefined ? levelOf(f.xp) : undefined);
        const myLevel = level(mine);
        const theirLevel = level(theirs);

        return [
            {
                at,
                who,
                victimId: victim.id,
                enemies,
                gank:
                    at < GANK_UNTIL_SECONDS &&
                    victim.role !== Role.Jungle &&
                    enemyJungler !== undefined &&
                    enemies.includes(enemyJungler.id),
                place,
                spot,
                inOwnLane: !!lane && place?.area === lane,
                duo,
                opponentId: opponent?.id,
                levelDiff:
                    myLevel !== undefined && theirLevel !== undefined
                        ? myLevel - theirLevel
                        : undefined,
                goldDiff:
                    mine?.totalGold !== undefined &&
                    theirs?.totalGold !== undefined
                        ? mine.totalGold - theirs.totalGold
                        : undefined,
                traded: tradedAfter(at, at),
                cost: costAfter(at),
            },
        ];
    });

    const duoDeaths: DuoDeath[] = [];
    const paired = new Set<DeathRead>();
    for (const mine of deaths.filter((d) => d.who === "me")) {
        const theirs = deaths.find(
            (d) =>
                d.who === "partner" &&
                !paired.has(d) &&
                Math.abs(d.at - mine.at) <= DUO_SECONDS,
        );
        if (!theirs) continue;
        paired.add(theirs);
        const first = Math.min(mine.at, theirs.at);
        const last = Math.max(mine.at, theirs.at);
        duoDeaths.push({
            at: first,
            traded: tradedAfter(first, last),
            cost: costAfter(first),
        });
    }
    for (const d of duoDeaths) {
        flags.push({
            at: d.at,
            kind: "duo-death",
            severity: 3,
            lost: d.cost?.thing,
        });
    }
    flags.push(
        ...reviewSignals({
            frames,
            raw,
            players,
            myTeam,
            me,
            partner,
            duration: game.gameDuration ?? 0,
            placeOf,
        }),
    );
    flags.sort((a, b) => b.severity - a.severity || a.at - b.at);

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
        deaths,
        duoDeaths,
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
