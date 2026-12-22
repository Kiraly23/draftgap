import { Role } from "../models/Role";
import {
    LcuTimeline,
    LcuTimelineEvent,
    MIN_GAME_SECONDS,
} from "../focus/lcu-games";
import type { MapPlace, ReviewFlag, ReviewPlayer } from "./game-review";

/**
 * Review signals: places in the game worth a look, read from the timeline.
 * Like the other flags they judge nothing. The timeline cannot say whether an
 * objective was contested, what a player could see, or why a jungler was
 * away: only levels and positions, one record a minute.
 */

/** Their jungler this many levels ahead at an objective is worth a look. */
export const LEVEL_GAP = 2;
/** The level the first big spike comes at. */
export const SPIKE_LEVEL = 6;
/** From this minute, the jungler's place is with the team. */
export const AWAY_FROM_SECONDS = 25 * 60;
/** Farther than this from every living teammate is away from the team. */
export const AWAY_UNITS = 3000;
/** Records in a row it takes: one alone can be a back or a ward. */
export const AWAY_RECORDS = 2;
/** No teammate closer than this when you die: you died alone. */
export const ALONE_UNITS = 2000;
/** A position record older than this says nothing about a death. */
export const FRESH_SECONDS = 10;
/** A player killed this recently is still dead. */
const DEAD_SECONDS = 30;

/** The objectives a jungler prepares for. */
const OBJECTIVES = new Set([
    "DRAGON",
    "ELDER_DRAGON",
    "HORDE",
    "RIFTHERALD",
    "BARON_NASHOR",
    "ATAKHAN",
]);
/** The same objective's kills this close together are one take (the grubs). */
const SAME_TAKE_SECONDS = 60;

/** Experience it takes to reach each level, from level 1. */
const LEVEL_XP = [
    0, 280, 660, 1140, 1720, 2400, 3180, 4060, 5040, 6120, 7300, 8580, 9960,
    11440, 13020, 14700, 16480, 18360,
];
const levelOf = (xp: number) => LEVEL_XP.filter((t) => t <= xp).length;

type Frame = NonNullable<LcuTimeline["frames"]>[number];
type Point = { x: number; y: number };

export type SignalInput = {
    frames: Frame[];
    /** The timeline's events, in time order. */
    raw: LcuTimelineEvent[];
    players: ReviewPlayer[];
    myTeam: number;
    me: ReviewPlayer;
    partner?: ReviewPlayer;
    /** Seconds. */
    duration: number;
    placeOf: (x: number, y: number, myTeam: number) => MapPlace;
};

const frameSeconds = (f: Frame, i: number) => (f.timestamp ?? i * 60000) / 1000;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

function positionIn(f: Frame, id: number): Point | undefined {
    const p = f.participantFrames?.[String(id)]?.position;
    return p?.x !== undefined && p?.y !== undefined
        ? { x: p.x, y: p.y }
        : undefined;
}

function levelIn(f: Frame, id: number) {
    const pf = f.participantFrames?.[String(id)];
    return pf?.level ?? (pf?.xp !== undefined ? levelOf(pf.xp) : undefined);
}

/** Whether a player was killed in the seconds before a moment. */
function deadAt(raw: LcuTimelineEvent[], id: number, at: number) {
    return raw.some(
        (e) =>
            e.type === "CHAMPION_KILL" &&
            e.victimId === id &&
            (e.timestamp ?? 0) / 1000 <= at &&
            (e.timestamp ?? 0) / 1000 > at - DEAD_SECONDS,
    );
}

/**
 * At each objective, the junglers' levels at the last record strictly before
 * it, so the experience the objective gives never counts. Only when yours is
 * behind: two levels, or short of 6 against theirs at 6 or more.
 */
export function objectiveLevelGaps(input: SignalInput): ReviewFlag[] {
    const { frames, raw, players, myTeam } = input;
    const ours = players.find(
        (p) => p.teamId === myTeam && p.role === Role.Jungle,
    );
    const theirs = players.find(
        (p) => p.teamId !== myTeam && p.role === Role.Jungle,
    );
    if (!ours || !theirs) return [];

    const flags: ReviewFlag[] = [];
    let last: { monster: string; at: number } | undefined;
    for (const e of raw) {
        if (
            e.type !== "ELITE_MONSTER_KILL" ||
            !OBJECTIVES.has(e.monsterType ?? "")
        ) {
            continue;
        }
        const at = (e.timestamp ?? 0) / 1000;
        const sameTake =
            last !== undefined &&
            last.monster === e.monsterType &&
            at - last.at <= SAME_TAKE_SECONDS;
        last = { monster: e.monsterType!, at };
        if (sameTake) continue;

        const index = frames.findLastIndex((f, i) => frameSeconds(f, i) < at);
        if (index < 0) continue;
        const mine = levelIn(frames[index], ours.id);
        const their = levelIn(frames[index], theirs.id);
        if (mine === undefined || their === undefined) continue;
        const behind =
            their - mine >= LEVEL_GAP ||
            (mine < SPIKE_LEVEL && their >= SPIKE_LEVEL);
        if (!behind) continue;
        flags.push({
            at: Math.round(at),
            kind: "objective-level-gap",
            severity: 1,
            lost: e.monsterType,
            levels: [mine, their],
            mine: ours.id === input.me.id,
        });
    }
    return flags;
}

/**
 * Your jungler farther than AWAY_UNITS from every living teammate after
 * 25 minutes, on two records in a row or more, told once per stretch.
 * Not in base, not dead; a missing position ends the stretch.
 */
export function jungleAway(input: SignalInput): ReviewFlag[] {
    const { frames, raw, players, myTeam, placeOf } = input;
    const jungler = players.find(
        (p) => p.teamId === myTeam && p.role === Role.Jungle,
    );
    if (!jungler) return [];
    const mates = players.filter((p) => p.teamId === myTeam && p !== jungler);

    const away = frames.map((f, i) => {
        const at = frameSeconds(f, i);
        if (at < AWAY_FROM_SECONDS || at > input.duration) return false;
        const spot = positionIn(f, jungler.id);
        if (!spot || deadAt(raw, jungler.id, at)) return false;
        if (placeOf(spot.x, spot.y, myTeam).area === "base") return false;
        const others = mates
            .filter((m) => !deadAt(raw, m.id, at))
            .map((m) => positionIn(f, m.id))
            .filter((p): p is Point => p !== undefined);
        if (!others.length) return false;
        return Math.min(...others.map((p) => distance(p, spot))) > AWAY_UNITS;
    });

    const flags: ReviewFlag[] = [];
    let start = -1;
    for (let i = 0; i <= away.length; i++) {
        if (away[i]) {
            if (start < 0) start = i;
            continue;
        }
        if (start >= 0 && i - start >= AWAY_RECORDS) {
            flags.push({
                at: Math.round(frameSeconds(frames[start], start)),
                kind: "jungle-away",
                severity: 1,
                amount: i - start,
                mine: jungler.id === input.me.id,
            });
        }
        start = -1;
    }
    return flags;
}

/**
 * Your death or your duo's with no living teammate within ALONE_UNITS, by
 * the kill's own position and a record at most FRESH_SECONDS before it.
 * With records a minute apart, most deaths have none: then it says nothing.
 */
export function deathsAlone(input: SignalInput): ReviewFlag[] {
    const { frames, raw, players, myTeam, me, partner } = input;
    const flags: ReviewFlag[] = [];
    for (const e of raw) {
        if (e.type !== "CHAMPION_KILL") continue;
        const victim =
            e.victimId === me.id
                ? me
                : partner && e.victimId === partner.id
                  ? partner
                  : undefined;
        if (!victim) continue;
        if (e.position?.x === undefined || e.position?.y === undefined)
            continue;
        const spot = { x: e.position.x, y: e.position.y };
        const at = (e.timestamp ?? 0) / 1000;
        const index = frames.findLastIndex((f, i) => frameSeconds(f, i) <= at);
        if (
            index < 0 ||
            at - frameSeconds(frames[index], index) > FRESH_SECONDS
        ) {
            continue;
        }
        const others = players
            .filter((p) => p.teamId === myTeam && p.id !== victim.id)
            .filter((p) => !deadAt(raw, p.id, at))
            .map((p) => positionIn(frames[index], p.id))
            .filter((p): p is Point => p !== undefined);
        if (!others.length) continue;
        if (Math.min(...others.map((p) => distance(p, spot))) <= ALONE_UNITS) {
            continue;
        }
        flags.push({
            at: Math.round(at),
            kind: "death-alone",
            severity: 1,
            mine: victim === me,
        });
    }
    return flags;
}

/** All three, none for a remake. */
export function reviewSignals(input: SignalInput): ReviewFlag[] {
    if (input.duration < MIN_GAME_SECONDS || !input.frames.length) return [];
    return [
        ...objectiveLevelGaps(input),
        ...jungleAway(input),
        ...deathsAlone(input),
    ];
}
