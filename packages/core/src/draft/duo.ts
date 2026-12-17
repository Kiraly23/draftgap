import { Dataset } from "../models/dataset/Dataset";
import { Role } from "../models/Role";
import { AnalyzeDraftConfig, DraftResult, analyzeDraft } from "./analysis";
import { getStats } from "./utils";

export type DuoPlayer = {
    role: Role;
    /** Champion keys this player is willing to play. Empty = let the data decide. */
    pool: string[];
};

export type DuoPick = {
    championKey: string;
    role: Role;
    /** Individual strength of this champion in this role (rating points). */
    championRating: number;
};

export type DuoPairSuggestion = {
    me: DuoPick;
    duo: DuoPick;
    /** Predicted winrate of the whole draft with this pair added. */
    winrate: number;
    /** Synergy between the two duo champions (rating points). */
    synergyRating: number;
    /** Synergy of the pair with the rest of the allied team (rating points). */
    teamSynergyRating: number;
    /** Sum of the pair's matchups against the known enemy picks (rating points). */
    matchupRating: number;
    draftResult: DraftResult;
};

export type DuoSuggestionsResult = {
    pairs: DuoPairSuggestion[];
    meLocked: boolean;
    duoLocked: boolean;
};

export type DuoSuggestionsOptions = {
    me: DuoPlayer;
    duo: DuoPlayer;
    bans?: Iterable<string>;
    /** How many champions to consider for a player whose pool is empty. */
    autoPoolSize?: number;
    /** Maximum number of pairs to return. */
    limit?: number;
};

const DEFAULT_AUTO_POOL_SIZE = 25;
const DEFAULT_LIMIT = 50;

export function getDuoSuggestions(
    dataset: Dataset,
    fullDataset: Dataset,
    team: Map<Role, string>,
    enemy: Map<Role, string>,
    config: AnalyzeDraftConfig,
    options: DuoSuggestionsOptions,
): DuoSuggestionsResult {
    const { me, duo } = options;
    const meLocked = team.has(me.role);
    const duoLocked = team.has(duo.role);

    if (me.role === duo.role) {
        return { pairs: [], meLocked, duoLocked };
    }

    const unavailable = new Set<string>([
        ...enemy.values(),
        ...(options.bans ?? []),
    ]);
    // Teammates (other than the duo's own slots) can't be picked either.
    for (const [role, championKey] of team) {
        if (role !== me.role && role !== duo.role) unavailable.add(championKey);
    }

    // The rest of the team, without the duo's slots.
    const baseTeam = new Map(team);
    baseTeam.delete(me.role);
    baseTeam.delete(duo.role);

    const candidatesFor = (player: DuoPlayer) => {
        const locked = team.get(player.role);
        if (locked !== undefined) return [locked];
        return getCandidates(
            dataset,
            fullDataset,
            baseTeam,
            enemy,
            config,
            player,
            unavailable,
            options.autoPoolSize ?? DEFAULT_AUTO_POOL_SIZE,
        );
    };

    const meCandidates = candidatesFor(me);
    const duoCandidates = candidatesFor(duo);

    const pairs: DuoPairSuggestion[] = [];
    for (const meKey of meCandidates) {
        for (const duoKey of duoCandidates) {
            if (meKey === duoKey) continue;

            const draftTeam = new Map(baseTeam);
            draftTeam.set(me.role, meKey);
            draftTeam.set(duo.role, duoKey);

            const draftResult = analyzeDraft(
                dataset,
                fullDataset,
                draftTeam,
                enemy,
                config,
            );

            pairs.push(
                describePair(draftResult, me.role, meKey, duo.role, duoKey),
            );
        }
    }

    pairs.sort((a, b) => b.winrate - a.winrate);

    return {
        pairs: pairs.slice(0, options.limit ?? DEFAULT_LIMIT),
        meLocked,
        duoLocked,
    };
}

function getCandidates(
    dataset: Dataset,
    fullDataset: Dataset,
    baseTeam: Map<Role, string>,
    enemy: Map<Role, string>,
    config: AnalyzeDraftConfig,
    player: DuoPlayer,
    unavailable: Set<string>,
    autoPoolSize: number,
) {
    const isPlayable = (championKey: string) =>
        dataset.championData[championKey] !== undefined &&
        !unavailable.has(championKey) &&
        // Same games scaling as the regular suggestions (30 days -> 7 days).
        (getStats(fullDataset, championKey, player.role).games / 30) * 7 >=
            config.minGames &&
        getStats(dataset, championKey, player.role).games > 0;

    if (player.pool.length > 0) {
        return [...new Set(player.pool)].filter(isPlayable);
    }

    // No pool: keep the champions that would be the best solo pick in this role.
    return Object.keys(dataset.championData)
        .filter(isPlayable)
        .map((championKey) => {
            const draftTeam = new Map(baseTeam);
            draftTeam.set(player.role, championKey);
            const { winrate } = analyzeDraft(
                dataset,
                fullDataset,
                draftTeam,
                enemy,
                config,
            );
            return { championKey, winrate };
        })
        .sort((a, b) => b.winrate - a.winrate)
        .slice(0, autoPoolSize)
        .map((c) => c.championKey);
}

function describePair(
    draftResult: DraftResult,
    meRole: Role,
    meKey: string,
    duoRole: Role,
    duoKey: string,
): DuoPairSuggestion {
    const isDuoChampion = (role: Role, key: string) =>
        (role === meRole && key === meKey) ||
        (role === duoRole && key === duoKey);

    const championRating = (role: Role, key: string) =>
        draftResult.allyChampionRating.championResults.find(
            (c) => c.role === role && c.championKey === key,
        )?.rating ?? 0;

    let synergyRating = 0;
    let teamSynergyRating = 0;
    for (const d of draftResult.allyDuoRating.duoResults) {
        const a = isDuoChampion(d.roleA, d.championKeyA);
        const b = isDuoChampion(d.roleB, d.championKeyB);
        if (a && b) synergyRating += d.rating;
        else if (a || b) teamSynergyRating += d.rating;
    }

    const matchupRating = draftResult.matchupRating.matchupResults
        .filter((m) => isDuoChampion(m.roleA, m.championKeyA))
        .reduce((sum, m) => sum + m.rating, 0);

    return {
        me: {
            championKey: meKey,
            role: meRole,
            championRating: championRating(meRole, meKey),
        },
        duo: {
            championKey: duoKey,
            role: duoRole,
            championRating: championRating(duoRole, duoKey),
        },
        winrate: draftResult.winrate,
        synergyRating,
        teamSynergyRating,
        matchupRating,
        draftResult,
    };
}
