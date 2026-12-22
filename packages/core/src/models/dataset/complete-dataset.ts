import { ROLES } from "../Role";
import { Dataset } from "./Dataset";
import { ChampionRoleData } from "./ChampionRoleData";

/**
 * Below this many expected games, a role without any is one nobody plays
 * rather than one the collection missed.
 */
const MIN_EXPECTED_GAMES = 100;

/**
 * Fills what the collection missed in the current patch from the last 30 days.
 * A run cut short leaves champions out, or some of their roles at zero games:
 * they would vanish from the suggestions, and crash whatever names them. Their
 * 30-day figures, brought down to the patch's volume, stand in for them.
 */
export function completeDataset(patch: Dataset, month: Dataset): Dataset {
    // How much of the 30 days the patch holds, on what both of them have
    let patchGames = 0;
    let monthGames = 0;
    for (const [key, champion] of Object.entries(patch.championData)) {
        for (const role of ROLES) {
            const games = champion.statsByRole[role]?.games ?? 0;
            const full = month.championData[key]?.statsByRole[role]?.games ?? 0;
            if (!games || !full) continue;
            patchGames += games;
            monthGames += full;
        }
    }
    const share = monthGames ? patchGames / monthGames : 0;

    const scaled = (stats: { games: number; wins: number }) => ({
        games: stats.games * share,
        wins: stats.wins * share,
    });
    // As in a published patch: no matchup nor duo, which are read from the
    // 30 days
    const estimate = (stats: ChampionRoleData): ChampionRoleData => ({
        ...stats,
        ...scaled(stats),
        matchup: {} as ChampionRoleData["matchup"],
        synergy: {} as ChampionRoleData["synergy"],
        statsByTime: stats.statsByTime.map(scaled),
    });

    const championData = { ...patch.championData };
    let filled = false;
    for (const [key, full] of Object.entries(month.championData)) {
        const champion = patch.championData[key];
        const missing = ROLES.filter(
            (role) =>
                full.statsByRole[role] &&
                !champion?.statsByRole[role]?.games &&
                (!champion ||
                    full.statsByRole[role].games * share >= MIN_EXPECTED_GAMES),
        );
        if (champion && !missing.length) continue;
        filled = true;
        championData[key] = {
            ...(champion ?? full),
            statsByRole: {
                ...champion?.statsByRole,
                ...Object.fromEntries(
                    missing.map((role) => [
                        role,
                        estimate(full.statsByRole[role]),
                    ]),
                ),
            } as Record<(typeof ROLES)[number], ChampionRoleData>,
        };
    }
    return filled ? { ...patch, championData } : patch;
}
