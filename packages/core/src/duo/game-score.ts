import { Role } from "../models/Role";

/**
 * A score for each player of a game, out of 100, in the spirit of dpm.lol's:
 * dpm.lol's formula is not public and its data sits behind Cloudflare, so it
 * is not that score. Each player is set against the nine others of the same
 * game, for want of averages by role and rank: a mark of how the game went,
 * not of a player's level.
 */

/** What the score reads of a player, from the game and its timeline. */
export type LobbyPlayer = {
    id: number;
    teamId: number;
    role?: Role;
    /** Share of the team's kills taken part in. */
    killParticipation: number;
    /** (kills + assists) / max(deaths, 1). */
    kda: number;
    /** Share of the team's champion damage. */
    damageShare: number;
    csPerMinute: number;
    visionPerMinute: number;
    /**
     * Gold plus experience ahead of the direct opponent at 15 minutes;
     * absent without a timeline or a game that long.
     */
    laneLead?: number;
    /** Epic monsters last-hit: dragons, grubs, Herald, Baron, Atakhan. */
    epicMonsters: number;
    /** Lane-phase kills taken part in. */
    earlyKills: number;
};

export type ScorePartId =
    | "participation"
    | "kda"
    | "damage"
    | "lane"
    | "farm"
    | "vision"
    | "epic"
    | "early";

export type ScorePart = {
    id: ScorePartId;
    /** 0 (worst) to 1 (best). */
    value: number;
    weight: number;
    /**
     * The player's own figure: a share (0 to 1), a ratio, per minute, the
     * lane lead in gold plus XP, or a count. Absent when it is not known.
     */
    stat?: number;
    /** Place among the ten on that stat, 1 the best; for ranked stats. */
    place?: number;
    /** The opposite number's figure, for what is set against it alone. */
    versus?: number;
};

export type GameScore = {
    /** 0 to 100. */
    score: number;
    /** Place among the ten, 1 the best; ties share the better place. */
    rank: number;
    /** Best of the winning team, or of the losing one. */
    badge?: "mvp" | "ace";
    parts: ScorePart[];
};

/** Gold plus experience at 15 minutes past which a lane is won outright. */
export const LANE_LEAD_CAP = 3000;
/** Points a win adds, out of 100. */
export const WIN_BONUS = 5;

const LANER: Partial<Record<ScorePartId, number>> = {
    participation: 0.15,
    kda: 0.15,
    damage: 0.2,
    lane: 0.2,
    farm: 0.2,
    vision: 0.1,
};
const WEIGHTS: Record<Role, Partial<Record<ScorePartId, number>>> = {
    [Role.Top]: LANER,
    [Role.Middle]: LANER,
    [Role.Bottom]: LANER,
    // A support's farm is not its job; its vision is
    [Role.Support]: {
        participation: 0.25,
        kda: 0.15,
        damage: 0.15,
        lane: 0.15,
        vision: 0.3,
    },
    // A jungler's farm is its camps: what it shows is objectives and ganks
    [Role.Jungle]: {
        participation: 0.2,
        kda: 0.15,
        damage: 0.15,
        lane: 0.1,
        vision: 0.1,
        epic: 0.2,
        early: 0.1,
    },
};

/** Where a value sits among the lobby's: 0 the lowest, 1 the highest. */
function placeAmong(value: number, all: number[]) {
    if (all.length < 2) return 0.5;
    let below = 0;
    let equal = 0;
    for (const v of all) {
        if (v < value) below++;
        else if (v === value) equal++;
    }
    // Ties share the places they cover; the player itself is one of them
    return (below + (equal - 1) / 2) / (all.length - 1);
}

/** Your share of what you and your opposite number got: 0.5 for none. */
const shareOf = (mine: number, theirs: number) =>
    mine + theirs > 0 ? mine / (mine + theirs) : 0.5;

export function scoreLobby(
    players: LobbyPlayer[],
    winningTeam: number | undefined,
): Map<number, GameScore> {
    const column = (f: (p: LobbyPlayer) => number) => players.map(f);
    const columns = {
        participation: column((p) => p.killParticipation),
        kda: column((p) => p.kda),
        damage: column((p) => p.damageShare),
        farm: column((p) => p.csPerMinute),
        vision: column((p) => p.visionPerMinute),
    };
    const opposite = (p: LobbyPlayer) =>
        p.role === undefined
            ? undefined
            : players.find((o) => o.teamId !== p.teamId && o.role === p.role);

    const valueOf = (p: LobbyPlayer, id: ScorePartId) => {
        switch (id) {
            case "participation":
                return placeAmong(p.killParticipation, columns.participation);
            case "kda":
                return placeAmong(p.kda, columns.kda);
            case "damage":
                return placeAmong(p.damageShare, columns.damage);
            case "farm":
                return placeAmong(p.csPerMinute, columns.farm);
            case "vision":
                return placeAmong(p.visionPerMinute, columns.vision);
            case "lane": {
                if (p.laneLead === undefined) return 0.5;
                const lead = Math.max(
                    -LANE_LEAD_CAP,
                    Math.min(LANE_LEAD_CAP, p.laneLead),
                );
                return 0.5 + lead / (2 * LANE_LEAD_CAP);
            }
            case "epic":
                return shareOf(p.epicMonsters, opposite(p)?.epicMonsters ?? 0);
            case "early":
                return shareOf(p.earlyKills, opposite(p)?.earlyKills ?? 0);
        }
    };

    /** Place among the lobby, 1 the highest; ties share the better one. */
    const placeOf = (value: number, all: number[]) =>
        1 + all.filter((v) => v > value).length;
    const detailOf = (
        p: LobbyPlayer,
        id: ScorePartId,
    ): Pick<ScorePart, "stat" | "place" | "versus"> => {
        switch (id) {
            case "participation":
                return {
                    stat: p.killParticipation,
                    place: placeOf(p.killParticipation, columns.participation),
                };
            case "kda":
                return { stat: p.kda, place: placeOf(p.kda, columns.kda) };
            case "damage":
                return {
                    stat: p.damageShare,
                    place: placeOf(p.damageShare, columns.damage),
                };
            case "farm":
                return {
                    stat: p.csPerMinute,
                    place: placeOf(p.csPerMinute, columns.farm),
                };
            case "vision":
                return {
                    stat: p.visionPerMinute,
                    place: placeOf(p.visionPerMinute, columns.vision),
                };
            case "lane":
                return { stat: p.laneLead };
            case "epic":
                return {
                    stat: p.epicMonsters,
                    versus: opposite(p)?.epicMonsters ?? 0,
                };
            case "early":
                return {
                    stat: p.earlyKills,
                    versus: opposite(p)?.earlyKills ?? 0,
                };
        }
    };

    const raw = players.map((p) => {
        const weights = WEIGHTS[p.role ?? Role.Middle];
        const parts = (Object.keys(weights) as ScorePartId[]).map(
            (id): ScorePart => ({
                id,
                value: valueOf(p, id),
                weight: weights[id]!,
                ...detailOf(p, id),
            }),
        );
        const sum = parts.reduce((s, part) => s + part.value * part.weight, 0);
        const score = Math.round(
            (100 - WIN_BONUS) * sum +
                (p.teamId === winningTeam ? WIN_BONUS : 0),
        );
        return { player: p, score, parts };
    });

    const bestOf = (team: (teamId: number) => boolean) =>
        raw
            .filter((r) => team(r.player.teamId))
            .reduce<
                (typeof raw)[number] | undefined
            >((best, r) => (!best || r.score > best.score ? r : best), undefined);
    const mvp =
        winningTeam === undefined
            ? undefined
            : bestOf((t) => t === winningTeam);
    const ace =
        winningTeam === undefined
            ? undefined
            : bestOf((t) => t !== winningTeam);

    return new Map(
        raw.map((r) => [
            r.player.id,
            {
                score: r.score,
                rank: 1 + raw.filter((o) => o.score > r.score).length,
                badge: r === mvp ? "mvp" : r === ace ? "ace" : undefined,
                parts: r.parts,
            },
        ]),
    );
}
