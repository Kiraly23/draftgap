import { Role, ROLES } from "../models/Role";
import { Dataset } from "../models/dataset/Dataset";
import { lanePartnerRole } from "../focus/focus-analysis";

/** Gameflow phases in which a game is loading or being played. */
const LIVE_PHASES = new Set(["GameStart", "InProgress", "Reconnect"]);

const POSITION_ROLES: Record<string, Role> = {
    TOP: Role.Top,
    JUNGLE: Role.Jungle,
    MIDDLE: Role.Middle,
    MID: Role.Middle,
    BOTTOM: Role.Bottom,
    BOT: Role.Bottom,
    UTILITY: Role.Support,
    SUPPORT: Role.Support,
};

/** A player of the game being played, as the client tells it. */
export type LivePlayer = {
    championKey: string;
    /** The position the game gave, when it says. */
    position?: Role;
    puuid?: string;
};

export type LiveGame = {
    gameId: number;
    queueId?: number;
    me: LivePlayer;
    /** Your team, you included. */
    allies: LivePlayer[];
    enemies: LivePlayer[];
};

export function isLivePhase(phase: unknown) {
    return typeof phase === "string" && LIVE_PHASES.has(phase);
}

const records = (value: unknown) =>
    Array.isArray(value)
        ? value.filter(
              (v): v is Record<string, unknown> =>
                  typeof v === "object" && v !== null,
          )
        : [];

/**
 * The game being loaded or played, from the client's gameflow session, seen
 * from the player `puuid`. Undefined outside a game, or when that player is
 * not in it.
 */
export function parseGameflowSession(
    session: unknown,
    puuid: string,
): LiveGame | undefined {
    if (typeof session !== "object" || session === null || !puuid) {
        return undefined;
    }
    const s = session as Record<string, unknown>;
    if (!isLivePhase(s.phase)) return undefined;
    if (typeof s.gameData !== "object" || s.gameData === null) return undefined;
    const data = s.gameData as Record<string, unknown>;
    const gameId = data.gameId;
    if (typeof gameId !== "number" || !Number.isSafeInteger(gameId)) {
        return undefined;
    }
    if (gameId <= 0) return undefined;

    // The champions as picked, for team lists that leave them out
    const picked = new Map<string, number>();
    for (const selection of records(data.playerChampionSelections)) {
        if (
            typeof selection.puuid === "string" &&
            typeof selection.championId === "number"
        ) {
            picked.set(selection.puuid, selection.championId);
        }
    }

    const team = (value: unknown) =>
        records(value).flatMap((p): LivePlayer[] => {
            const id =
                typeof p.puuid === "string" && p.puuid ? p.puuid : undefined;
            const champion =
                typeof p.championId === "number" && p.championId > 0
                    ? p.championId
                    : id
                      ? picked.get(id)
                      : undefined;
            if (!champion || champion <= 0) return [];
            const position =
                typeof p.selectedPosition === "string"
                    ? POSITION_ROLES[p.selectedPosition.toUpperCase()]
                    : undefined;
            return [{ championKey: String(champion), position, puuid: id }];
        });

    const one = team(data.teamOne);
    const two = team(data.teamTwo);
    const inOne = one.some((p) => p.puuid === puuid);
    if (!inOne && !two.some((p) => p.puuid === puuid)) return undefined;

    const allies = inOne ? one : two;
    const queue = data.queue as Record<string, unknown> | undefined;
    return {
        gameId,
        queueId: typeof queue?.id === "number" ? queue.id : undefined,
        me: allies.find((p) => p.puuid === puuid)!,
        allies,
        enemies: inOne ? two : one,
    };
}

export type LineUp = {
    /** The champion in each position. */
    comp: Map<Role, string>;
    /** Positions guessed from how often each champion plays them. */
    guessed: Set<Role>;
};

/**
 * Who plays where: the position the game gave, else the likeliest way to
 * spread the others over the free positions, from how often each champion
 * plays each role. Champions the dataset does not know are left out.
 */
export function lineUp(dataset: Dataset, players: LivePlayer[]): LineUp {
    const comp = new Map<Role, string>();
    const unplaced: string[] = [];
    for (const player of players) {
        if (!dataset.championData[player.championKey]) continue;
        if (player.position !== undefined && !comp.has(player.position)) {
            comp.set(player.position, player.championKey);
        } else {
            unplaced.push(player.championKey);
        }
    }

    // Every way to put the others in the free positions, scored by how
    // often each champion plays there. One game is added to each role so a
    // champion never seen in a position does not zero out every option.
    const free = ROLES.filter((role) => !comp.has(role));
    const others = unplaced.slice(0, free.length);
    const logShare = (key: string, role: Role) => {
        const stats = dataset.championData[key].statsByRole;
        const total = ROLES.reduce<number>(
            (sum, r) => sum + (stats[r]?.games ?? 0),
            0,
        );
        return Math.log(
            ((stats[role]?.games ?? 0) + 1) / (total + ROLES.length),
        );
    };

    let best: Role[] = [];
    let bestScore = -Infinity;
    const place = (index: number, used: Role[], score: number) => {
        if (index === others.length) {
            if (score > bestScore) {
                bestScore = score;
                best = [...used];
            }
            return;
        }
        for (const role of free) {
            if (used.includes(role)) continue;
            used.push(role);
            place(index + 1, used, score + logShare(others[index], role));
            used.pop();
        }
    };
    place(0, [], 0);

    const guessed = new Set<Role>();
    best.forEach((role, i) => {
        comp.set(role, others[i]);
        guessed.add(role);
    });
    return { comp, guessed };
}

/** The position of a champion in a line-up. */
export function positionOf(line: LineUp, championKey: string) {
    for (const [role, key] of line.comp) {
        if (key === championKey) return role;
    }
    return undefined;
}

export type LaneMatchup = {
    championKey: string;
    role: Role;
    /** The enemy's position was guessed, not given by the game. */
    guessed: boolean;
    games: number;
    wins: number;
};

/**
 * Your champion against the enemies of your lane, as the dataset measured
 * it: both of the bottom lane for a bottom or support player.
 */
export function laneMatchups(
    dataset: Dataset,
    championKey: string,
    role: Role,
    enemies: LineUp,
): LaneMatchup[] {
    const stats = dataset.championData[championKey]?.statsByRole[role];
    const partner = lanePartnerRole(role);
    const roles = partner === undefined ? [role] : [role, partner];

    return roles.flatMap((r) => {
        const enemy = enemies.comp.get(r);
        if (!enemy) return [];
        const matchup = stats?.matchup?.[r]?.[enemy];
        return [
            {
                championKey: enemy,
                role: r,
                guessed: enemies.guessed.has(r),
                games: matchup?.games ?? 0,
                wins: matchup?.wins ?? 0,
            },
        ];
    });
}

/**
 * The share of a team's damage of each kind, from what each champion deals
 * in its position. Undefined when nothing is known.
 */
export function damageShares(dataset: Dataset, comp: Map<Role, string>) {
    let magic = 0;
    let physical = 0;
    let trueDamage = 0;
    for (const [role, key] of comp) {
        const profile =
            dataset.championData[key]?.statsByRole[role]?.damageProfile;
        if (!profile) continue;
        magic += profile.magic;
        physical += profile.physical;
        trueDamage += profile.true;
    }

    const total = magic + physical + trueDamage;
    if (!(total > 0)) return undefined;
    return {
        magic: magic / total,
        physical: physical / total,
        true: trueDamage / total,
    };
}
