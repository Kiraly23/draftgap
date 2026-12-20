import { Role } from "../models/Role";
import { GameScore, LobbyPlayer, scoreLobby } from "./game-score";
import {
    LcuGame,
    LcuParticipant,
    LcuTimeline,
    LcuTimelineEvent,
    assignPositions,
} from "../focus/lcu-games";

/**
 * What a game played together says, read from the client's full game and its
 * timeline: how each lane went against its opponent, where the deaths and the
 * gold went, and the few points worth remembering.
 *
 * The thresholds come from the ADC recap of the rush's doc: a lane is won with
 * 300 gold up at 15 minutes, a bad matchup costs up to 20 CS at 10, and the
 * lane ends around 14 minutes.
 */

/** Raised when the reading changes, so stored analyses are read again. */
export const GAME_ANALYSIS_VERSION = 3;

/** The lane phase ends around 14 minutes, when the turret plates fall. */
export const LANE_END_SECONDS = 14 * 60;
/** A death the team answers with a kill this soon, either way, was traded. */
export const TRADE_SECONDS = 15;
/** Gold up at 15 minutes for a won lane, per the recap. */
export const LANE_LEAD = 300;
/** CS behind at 10 minutes that even a bad matchup does not explain. */
export const CS_GAP = 20;
/** A swing worth naming: this much team gold lost within SWING_MINUTES. */
export const SWING_GOLD = 1500;
export const SWING_MINUTES = 3;
/** A team lead worth naming when the game went the other way. */
export const THROW_GOLD = 2000;
/** Games of your own it takes before comparing a game to your average. */
export const MIN_BASELINE_GAMES = 5;
/** How far from your average a figure must be to be worth a line. */
const BASELINE_MARGIN = 0.15;

export type LaneDiff = { gold: number; cs: number; xp: number };

export type DeathRead = {
    /** Seconds into the game. */
    at: number;
    /** The killer's and assisters' champions; empty for an execution. */
    by: string[];
    /** The enemy jungler took part, during the lane phase. */
    gank: boolean;
    /** Your team took a kill within TRADE_SECONDS of it. */
    traded: boolean;
};

export type PlayerRead = {
    championKey: string;
    /** Where the map put the player, which may not be the planned role. */
    role?: Role;
    opponentKey?: string;
    kills: number;
    deaths: number;
    assists: number;
    cs: number;
    csPerMinute: number;
    cs10?: number;
    /** Against the lane opponent; absent without a timeline or a long game. */
    at10?: LaneDiff;
    at15?: LaneDiff;
    killParticipation: number;
    /** Shares of the team's champion damage and gold. */
    damageShare: number;
    goldShare: number;
    visionPerMinute: number;
    controlWards: number;
    deathReads: DeathRead[];
    /** Epic monsters (dragons, grubs, Herald, Baron, Atakhan) last-hit. */
    objectivesTaken?: number;
    /** Set against the lobby (see `scoreLobby`). */
    score?: GameScore;
};

export type ObjectiveKind =
    | "dragon"
    | "grubs"
    | "herald"
    | "baron"
    | "atakhan"
    | "tower"
    | "inhibitor";

export type GameMoment =
    | { kind: ObjectiveKind; at: number; ours: boolean }
    | { kind: "death"; at: number; who: "me" | "partner" };

export type Tally = { ours: number; theirs: number };

export type DuoGameAnalysis = {
    version: number;
    /** Seconds. */
    duration: number;
    win: boolean;
    me: PlayerRead;
    partner: PlayerRead;
    /** Kills you both took part in. */
    killsTogether: number;
    /** Lane-phase kills on the enemy bot lane your jungler took part in. */
    gankKills: number;
    /** Lane-phase kills on your bot lane the enemy jungler took part in. */
    gankedKills: number;
    /**
     * Lane-phase kills on each enemy lane your jungler took part in: where
     * the jungle played, and where it paid.
     */
    jungleGanks?: { top: number; middle: number; bot: number };
    objectives: Record<
        "dragons" | "grubs" | "heralds" | "barons" | "towers",
        Tally
    >;
    /** Your team's gold minus the enemy's, a value a minute from 0. */
    goldDiff: number[];
    /** Objectives and your two deaths, in order, for the gold chart. */
    moments: GameMoment[];
    /** When anyone on your team died, in seconds. */
    teamDeaths: number[];
};

const minuteOf = (timestamp?: number) => Math.round((timestamp ?? -1) / 60000);
const seconds = (timestamp?: number) => Math.round((timestamp ?? 0) / 1000);

const OBJECTIVES: Record<string, ObjectiveKind> = {
    DRAGON: "dragon",
    ELDER_DRAGON: "dragon",
    HORDE: "grubs",
    RIFTHERALD: "herald",
    BARON_NASHOR: "baron",
    ATAKHAN: "atakhan",
};

function participantOf(game: LcuGame, puuid: string) {
    const id = game.participantIdentities?.find(
        (identity) => identity.player?.puuid === puuid,
    )?.participantId;
    if (id === undefined) return undefined;
    return game.participants?.find((p) => p.participantId === id);
}

function csOf(p: LcuParticipant) {
    return (
        (p.stats?.totalMinionsKilled ?? 0) +
        (p.stats?.neutralMinionsKilled ?? 0)
    );
}

function frameAt(timeline: LcuTimeline | undefined, minute: number) {
    return timeline?.frames?.find((f) => minuteOf(f.timestamp) === minute);
}

function laneDiff(
    timeline: LcuTimeline | undefined,
    minute: number,
    mine: number,
    theirs: number | undefined,
): LaneDiff | undefined {
    if (theirs === undefined) return undefined;
    const frame = frameAt(timeline, minute);
    const a = frame?.participantFrames?.[String(mine)];
    const b = frame?.participantFrames?.[String(theirs)];
    if (!a || !b) return undefined;
    const cs = (f: typeof a) =>
        (f.minionsKilled ?? 0) + (f.jungleMinionsKilled ?? 0);
    return {
        gold: (a.totalGold ?? 0) - (b.totalGold ?? 0),
        cs: cs(a) - cs(b),
        xp: (a.xp ?? 0) - (b.xp ?? 0),
    };
}

/**
 * Reads a game the two of you played on the same team. Undefined when either
 * is missing from it, or when you were on opposite teams.
 */
export function analyzeDuoGame(
    game: LcuGame,
    timeline: LcuTimeline | undefined,
    mePuuid: string,
    partnerPuuid: string,
): DuoGameAnalysis | undefined {
    const me = participantOf(game, mePuuid);
    const partner = participantOf(game, partnerPuuid);
    if (!me?.participantId || !partner?.participantId) return undefined;
    if (me.teamId !== partner.teamId) return undefined;

    const participants = game.participants ?? [];
    const team = me.teamId;
    const allies = participants.filter((p) => p.teamId === team);
    const enemies = participants.filter((p) => p.teamId !== team);
    const byId = new Map(participants.map((p) => [p.participantId, p]));
    const isAlly = (id?: number) => byId.get(id)?.teamId === team;
    const keyOf = (id?: number) => String(byId.get(id)?.championId ?? "");

    const positions = assignPositions(game, timeline);
    const enemyIn = (role?: Role) =>
        role === undefined
            ? undefined
            : enemies.find((p) => positions.get(p.participantId!) === role);
    const enemyJungler = enemyIn(Role.Jungle)?.participantId;
    const allyJungler = allies.find(
        (p) => positions.get(p.participantId!) === Role.Jungle,
    )?.participantId;
    const botRoles: Role[] = [Role.Bottom, Role.Support];
    const inBot = (id?: number) =>
        botRoles.includes(positions.get(id ?? -1) as Role);

    const duration = game.gameDuration ?? 0;
    const minutes = Math.max(duration / 60, 1);
    const events = (timeline?.frames ?? []).flatMap((f) => f.events ?? []);
    const kills = events.filter((e) => e.type === "CHAMPION_KILL");
    const involved = (e: LcuTimelineEvent, id?: number) =>
        id !== undefined &&
        (e.killerId === id || (e.assistingParticipantIds ?? []).includes(id));

    const sum = (ps: LcuParticipant[], f: (p: LcuParticipant) => number) =>
        ps.reduce((total, p) => total + f(p), 0);
    const teamKills = sum(allies, (p) => p.stats?.kills ?? 0);
    const teamDamage = sum(
        allies,
        (p) => p.stats?.totalDamageDealtToChampions ?? 0,
    );
    const teamGold = sum(allies, (p) => p.stats?.goldEarned ?? 0);
    const share = (part: number, whole: number) => (whole ? part / whole : 0);

    function read(p: LcuParticipant): PlayerRead {
        const id = p.participantId!;
        const role = positions.get(id);
        const opponent = enemyIn(role);
        const cs = csOf(p);
        const frame10 = frameAt(timeline, 10)?.participantFrames?.[String(id)];
        const deathReads = kills
            .filter((e) => e.victimId === id)
            .map((e) => {
                const at = seconds(e.timestamp);
                const by = [e.killerId, ...(e.assistingParticipantIds ?? [])]
                    .filter((k): k is number => !!k && !isAlly(k))
                    .map(keyOf);
                return {
                    at,
                    by,
                    gank:
                        at < LANE_END_SECONDS &&
                        role !== Role.Jungle &&
                        involved(e, enemyJungler),
                    traded: kills.some(
                        (k) =>
                            isAlly(k.killerId) &&
                            Math.abs(seconds(k.timestamp) - at) <=
                                TRADE_SECONDS,
                    ),
                };
            });
        return {
            championKey: String(p.championId ?? ""),
            role,
            opponentKey: opponent ? String(opponent.championId) : undefined,
            kills: p.stats?.kills ?? 0,
            deaths: p.stats?.deaths ?? 0,
            assists: p.stats?.assists ?? 0,
            cs,
            csPerMinute: cs / minutes,
            cs10: frame10
                ? (frame10.minionsKilled ?? 0) +
                  (frame10.jungleMinionsKilled ?? 0)
                : undefined,
            at10: laneDiff(timeline, 10, id, opponent?.participantId),
            at15: laneDiff(timeline, 15, id, opponent?.participantId),
            killParticipation: share(
                (p.stats?.kills ?? 0) + (p.stats?.assists ?? 0),
                teamKills,
            ),
            damageShare: share(
                p.stats?.totalDamageDealtToChampions ?? 0,
                teamDamage,
            ),
            goldShare: share(p.stats?.goldEarned ?? 0, teamGold),
            visionPerMinute: (p.stats?.visionScore ?? 0) / minutes,
            controlWards: p.stats?.visionWardsBoughtInGame ?? 0,
            deathReads,
            objectivesTaken: events.filter(
                (e) =>
                    e.type === "ELITE_MONSTER_KILL" &&
                    e.killerId === id &&
                    OBJECTIVES[e.monsterType ?? ""] !== undefined,
            ).length,
        };
    }

    const lane = (e: LcuTimelineEvent) =>
        seconds(e.timestamp) < LANE_END_SECONDS;
    const gankKills = kills.filter(
        (e) =>
            lane(e) &&
            !isAlly(e.victimId) &&
            inBot(e.victimId) &&
            involved(e, allyJungler),
    ).length;
    const gankedIn = (roles: Role[]) =>
        kills.filter(
            (e) =>
                lane(e) &&
                !isAlly(e.victimId) &&
                roles.includes(positions.get(e.victimId ?? -1) as Role) &&
                involved(e, allyJungler),
        ).length;
    const jungleGanks = {
        top: gankedIn([Role.Top]),
        middle: gankedIn([Role.Middle]),
        bot: gankedIn(botRoles),
    };
    const gankedKills = kills.filter(
        (e) =>
            lane(e) &&
            isAlly(e.victimId) &&
            inBot(e.victimId) &&
            involved(e, enemyJungler),
    ).length;

    const moments: GameMoment[] = [];
    const objectives: DuoGameAnalysis["objectives"] = {
        dragons: { ours: 0, theirs: 0 },
        grubs: { ours: 0, theirs: 0 },
        heralds: { ours: 0, theirs: 0 },
        barons: { ours: 0, theirs: 0 },
        towers: { ours: 0, theirs: 0 },
    };
    const tally: Partial<Record<ObjectiveKind, Tally>> = {
        dragon: objectives.dragons,
        grubs: objectives.grubs,
        herald: objectives.heralds,
        baron: objectives.barons,
        tower: objectives.towers,
    };
    for (const e of events) {
        let kind: ObjectiveKind | undefined;
        let ours: boolean;
        if (e.type === "ELITE_MONSTER_KILL") {
            // No killer, no team: the client logs a Herald that way, and it
            // belongs to neither side
            kind = e.killerId ? OBJECTIVES[e.monsterType ?? ""] : undefined;
            ours = isAlly(e.killerId);
        } else if (e.type === "BUILDING_KILL") {
            kind =
                e.buildingType === "INHIBITOR_BUILDING" ? "inhibitor" : "tower";
            // A building's team is the one that lost it
            ours = e.teamId !== team;
        } else if (
            e.type === "CHAMPION_KILL" &&
            (e.victimId === me.participantId ||
                e.victimId === partner.participantId)
        ) {
            moments.push({
                kind: "death",
                at: seconds(e.timestamp),
                who: e.victimId === me.participantId ? "me" : "partner",
            });
            continue;
        } else continue;
        if (!kind) continue;
        moments.push({ kind, at: seconds(e.timestamp), ours });
        const t = tally[kind];
        if (t) t[ours ? "ours" : "theirs"]++;
    }

    // Every player of the game, for the score
    const lobby = participants.map((p): LobbyPlayer => {
        const id = p.participantId!;
        const role = positions.get(id);
        const mates = participants.filter((o) => o.teamId === p.teamId);
        const opponent =
            role === undefined
                ? undefined
                : participants.find(
                      (o) =>
                          o.teamId !== p.teamId &&
                          positions.get(o.participantId!) === role,
                  );
        const lead = laneDiff(timeline, 15, id, opponent?.participantId);
        const k = p.stats?.kills ?? 0;
        const d = p.stats?.deaths ?? 0;
        const a = p.stats?.assists ?? 0;
        return {
            id,
            teamId: p.teamId ?? 0,
            role,
            killParticipation: share(
                k + a,
                sum(mates, (m) => m.stats?.kills ?? 0),
            ),
            kda: (k + a) / Math.max(d, 1),
            damageShare: share(
                p.stats?.totalDamageDealtToChampions ?? 0,
                sum(mates, (m) => m.stats?.totalDamageDealtToChampions ?? 0),
            ),
            csPerMinute: csOf(p) / minutes,
            visionPerMinute: (p.stats?.visionScore ?? 0) / minutes,
            laneLead: lead ? lead.gold + lead.xp : undefined,
            epicMonsters: events.filter(
                (e) =>
                    e.type === "ELITE_MONSTER_KILL" &&
                    e.killerId === id &&
                    OBJECTIVES[e.monsterType ?? ""] !== undefined,
            ).length,
            earlyKills: kills.filter((e) => lane(e) && involved(e, id)).length,
        };
    });
    const winner = participants.find((p) => p.stats?.win)?.teamId;
    const scores = scoreLobby(lobby, winner);

    const goldDiff = (timeline?.frames ?? []).map((f) =>
        Object.values(f.participantFrames ?? {}).reduce(
            (diff, pf) =>
                diff +
                (isAlly(pf.participantId) ? 1 : -1) * (pf.totalGold ?? 0),
            0,
        ),
    );

    return {
        version: GAME_ANALYSIS_VERSION,
        duration,
        win: me.stats?.win ?? false,
        me: { ...read(me), score: scores.get(me.participantId) },
        partner: { ...read(partner), score: scores.get(partner.participantId) },
        killsTogether: kills.filter(
            (e) =>
                involved(e, me.participantId) &&
                involved(e, partner.participantId),
        ).length,
        gankKills,
        gankedKills,
        jungleGanks,
        objectives,
        goldDiff,
        moments,
        teamDeaths: kills
            .filter((e) => isAlly(e.victimId))
            .map((e) => seconds(e.timestamp)),
    };
}

// What to remember

export type Tone = "good" | "bad" | "neutral";

export type Baseline = {
    games: number;
    csPerMinute: number;
    damageShare: number;
};

export type Takeaway =
    | {
          kind: "lane";
          tone: Tone;
          /** Gold against the lane opponent at 15, else at 10. */
          lead: number;
          minute: 10 | 15;
          /** CS behind at 10, when past what a matchup explains. */
          csGap?: number;
          opponentKey?: string;
      }
    | { kind: "laneDeaths"; tone: Tone; deaths: number; ganked: number }
    | { kind: "ganks"; tone: Tone; ours: number; theirs: number }
    | {
          kind: "swing";
          tone: Tone;
          /** Minutes. */
          from: number;
          to: number;
          gold: number;
          deaths: number;
          lost: ObjectiveKind[];
      }
    | { kind: "throw"; tone: Tone; lead: number }
    | { kind: "comeback"; tone: Tone; deficit: number }
    | { kind: "dryDeaths"; tone: Tone; dry: number; deaths: number }
    | { kind: "dragons"; tone: Tone; dragons: Tally }
    | {
          kind: "versus";
          tone: Tone;
          metric: "csPerMinute" | "damageShare";
          value: number;
          average: number;
      };

/** Your averages over the games read, to compare one of them against. */
export function baselineOf(analyses: DuoGameAnalysis[]): Baseline {
    const mean = (f: (a: DuoGameAnalysis) => number) =>
        analyses.length
            ? analyses.reduce((s, a) => s + f(a), 0) / analyses.length
            : 0;
    return {
        games: analyses.length,
        csPerMinute: mean((a) => a.me.csPerMinute),
        damageShare: mean((a) => a.me.damageShare),
    };
}

/**
 * Where the game turned: the first few minutes in which your team lost at
 * least half of its worst drop, past SWING_GOLD. The worst drop alone is
 * most often the last fight of a lost game, when it was already decided: on
 * the rush's first two losses, the turn came 1 and 6 minutes before it.
 */
function turningPoint(a: DuoGameAnalysis) {
    const drops = a.goldDiff
        .slice(0, Math.max(0, a.goldDiff.length - SWING_MINUTES))
        .map((d, m) => ({
            from: m,
            to: m + SWING_MINUTES,
            gold: d - a.goldDiff[m + SWING_MINUTES],
        }));
    const worst = Math.max(0, ...drops.map((d) => d.gold));
    return drops.find((d) => d.gold >= SWING_GOLD && d.gold >= worst / 2);
}

/**
 * The few points of a game worth a line, from your side as the bot laner:
 * the lane, the deaths, the ganks both ways, where the gold went, and how
 * the game compares to your own average once there are enough of them.
 */
export function gameTakeaways(
    a: DuoGameAnalysis,
    baseline?: Baseline,
): Takeaway[] {
    const out: Takeaway[] = [];
    const me = a.me;

    const at = me.at15 ?? me.at10;
    if (at) {
        const csGap =
            me.at10 && me.at10.cs <= -CS_GAP ? -me.at10.cs : undefined;
        out.push({
            kind: "lane",
            tone:
                at.gold >= LANE_LEAD
                    ? "good"
                    : at.gold <= -LANE_LEAD || csGap
                      ? "bad"
                      : "neutral",
            lead: at.gold,
            minute: me.at15 ? 15 : 10,
            csGap,
            opponentKey: me.opponentKey,
        });
    }

    const laneDeaths = me.deathReads.filter((d) => d.at < LANE_END_SECONDS);
    if (laneDeaths.length === 0 || laneDeaths.length >= 2) {
        out.push({
            kind: "laneDeaths",
            tone: laneDeaths.length ? "bad" : "good",
            deaths: laneDeaths.length,
            ganked: laneDeaths.filter((d) => d.gank).length,
        });
    }

    if (a.gankKills || a.gankedKills) {
        out.push({
            kind: "ganks",
            tone:
                a.gankKills > a.gankedKills
                    ? "good"
                    : a.gankKills < a.gankedKills
                      ? "bad"
                      : "neutral",
            ours: a.gankKills,
            theirs: a.gankedKills,
        });
    }

    const swing = turningPoint(a);
    if (swing) {
        const within = (m: GameMoment) =>
            m.at >= swing.from * 60 && m.at <= swing.to * 60;
        out.push({
            kind: "swing",
            tone: "bad",
            ...swing,
            deaths: a.teamDeaths.filter(
                (t) => t >= swing.from * 60 && t <= swing.to * 60,
            ).length,
            lost: a.moments
                .filter(
                    (m): m is Extract<GameMoment, { ours: boolean }> =>
                        m.kind !== "death" && !m.ours && within(m),
                )
                .map((m) => m.kind),
        });
    }

    const lead = Math.max(0, ...a.goldDiff);
    const deficit = Math.max(0, ...a.goldDiff.map((d) => -d));
    if (!a.win && lead >= THROW_GOLD) {
        out.push({ kind: "throw", tone: "bad", lead });
    } else if (a.win && deficit >= THROW_GOLD) {
        out.push({ kind: "comeback", tone: "good", deficit });
    }

    const dry = me.deathReads.filter((d) => !d.traded).length;
    if (me.deathReads.length >= 3 && dry / me.deathReads.length >= 0.6) {
        out.push({
            kind: "dryDeaths",
            tone: "bad",
            dry,
            deaths: me.deathReads.length,
        });
    }

    const dragons = a.objectives.dragons;
    if (Math.abs(dragons.ours - dragons.theirs) >= 2) {
        out.push({
            kind: "dragons",
            tone: dragons.ours > dragons.theirs ? "good" : "bad",
            dragons,
        });
    }

    if (baseline && baseline.games >= MIN_BASELINE_GAMES) {
        for (const metric of ["csPerMinute", "damageShare"] as const) {
            const value = me[metric];
            const average = baseline[metric];
            if (!average) continue;
            const gap = value / average - 1;
            if (Math.abs(gap) < BASELINE_MARGIN) continue;
            out.push({
                kind: "versus",
                tone: gap > 0 ? "good" : "bad",
                metric,
                value,
                average,
            });
        }
    }

    return out;
}

/**
 * The takeaway that explains the result best, for a game seen at a glance in
 * a list: how a loss slipped away, or how a win was taken. The order follows
 * the story of a game: a lead thrown or a deficit overturned says the most,
 * then the stretch where it turned, then the lane, then the rest. Only one
 * that points the way of the result is picked, when there is one.
 */
export function headlineTakeaway(
    takeaways: Takeaway[],
    win: boolean,
): Takeaway | undefined {
    const order: Takeaway["kind"][] = win
        ? ["comeback", "lane", "ganks", "dragons", "laneDeaths", "versus"]
        : [
              "throw",
              "swing",
              "lane",
              "laneDeaths",
              "dryDeaths",
              "ganks",
              "dragons",
              "versus",
          ];
    const tone: Tone = win ? "good" : "bad";
    for (const kind of order) {
        const found = takeaways.find((t) => t.kind === kind && t.tone === tone);
        if (found) return found;
    }
    return takeaways[0];
}
