import { ChampionData } from "./ChampionData";
import { deleteChampionRoleDataMatchupSynergyData } from "./ChampionRoleData";
import { RuneData, RunePathData, StatShardData } from "./RuneData";
import { ItemData } from "./ItemData";
import { observedWinrate, ratingToWinrate, winrateToRating } from "../../rating/ratings";
import { SummonerSpellData } from "./SummonerSpellData";
import { PriorGames } from "../../risk/risk-level";

export const DATASET_VERSION = "6";

export interface Dataset {
    version: string;
    date: string;
    championData: Record<string, ChampionData>;

    /**
     * Prior strengths measured on this dataset, so the analysis shrinks each
     * kind of effect by what the current meta actually supports rather than by
     * constants baked into the client. Absent on datasets published before this
     * existed, and on ones with the matchup data stripped out — the client
     * falls back to its own reference values.
     */
    priorGames?: Partial<PriorGames>;

    itemData: Record<number, ItemData>;
    runeData: Record<number, RuneData>;
    runePathData: Record<number, RunePathData>;
    statShardData: Record<number, StatShardData>;
    summonerSpellData: Record<number, SummonerSpellData>;
}

export function deleteDatasetMatchupSynergyData(dataset: Dataset) {
    for (const champion of Object.values(dataset.championData)) {
        for (const role of Object.values(champion.statsByRole)) {
            deleteChampionRoleDataMatchupSynergyData(role);
        }
    }
}

export function removeRankBias(dataset: Dataset) {
    function getNewWins(wins: number, games: number, rankRating: number) {
        if (games <= 0 || !Number.isFinite(wins)) return 0;
        // Keep actual counts here. Smooth boundaries once, at scoring time.
        if (wins <= 0 || wins >= games) return Math.max(0, Math.min(games, wins));
        return ratingToWinrate(winrateToRating(wins / games) - rankRating) * games;
    }

    const rankWins = Object.values(dataset.championData).reduce(
        (sum, champion) =>
            sum +
            Object.values(champion.statsByRole).reduce(
                (sum, stats) => sum + stats.wins,
                0,
            ),
        0,
    );
    const rankGames = Object.values(dataset.championData).reduce(
        (sum, champion) =>
            sum +
            Object.values(champion.statsByRole).reduce(
                (sum, stats) => sum + stats.games,
                0,
            ),
        0,
    );
    const rankWinrate = observedWinrate({ wins: rankWins, games: rankGames });
    const rankRating = winrateToRating(rankWinrate);

    for (const championData of Object.values(dataset.championData)) {
        for (const roleData of Object.values(championData.statsByRole)) {
            // Fix base winrate
            roleData.wins = getNewWins(
                roleData.wins,
                roleData.games,
                rankRating,
            );

            // Fix matchups
            for (const matchupData of Object.values(roleData.matchup)) {
                for (const matchupRoleData of Object.values(matchupData)) {
                    matchupRoleData.wins = getNewWins(
                        matchupRoleData.wins,
                        matchupRoleData.games,
                        rankRating,
                    );
                }
            }

            // Fix duos
            for (const duoData of Object.values(roleData.synergy)) {
                for (const duoRoleData of Object.values(duoData)) {
                    duoRoleData.wins = getNewWins(
                        duoRoleData.wins,
                        duoRoleData.games,
                        rankRating,
                    );
                }
            }

            // Fix time stats
            for (const timeStats of Object.values(roleData.statsByTime)) {
                timeStats.wins = getNewWins(
                    timeStats.wins,
                    timeStats.games,
                    rankRating,
                );
            }
        }
    }
}
