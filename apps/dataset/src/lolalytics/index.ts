import type { ChampionData } from "@draftgap/core/src/models/dataset/ChampionData";
import type { ChampionSynergyData } from "@draftgap/core/src/models/dataset/ChampionSynergyData";
import type { ChampionMatchupData } from "@draftgap/core/src/models/dataset/ChampionMatchupData";
import { getRoleFromString, Role } from "@draftgap/core/src/models/Role";
import {
    type ChampionRoleData,
    defaultChampionRoleData,
} from "@draftgap/core/src/models/dataset/ChampionRoleData";
import { LOLALYTICS_ROLES, type LolalyticsRole } from "./roles";
import { getLolalyticsQwikChampion } from "./qwik";
import { getLolalyticsQwikChampion2 } from "./qwik-champion2";
import type { RiotChampion } from "../riot";
import { SourceUnavailable } from "../fetch";
import {
    DEFAULT_ELO_BRACKET,
    type EloBracket,
} from "@draftgap/core/src/models/rank/elo-bracket";

export async function getChampionDataFromLolalytics(
    version: string,
    champion: RiotChampion,
    tier: EloBracket = DEFAULT_ELO_BRACKET,
) {
    let championData, champion2Data;
    for (let attempt = 1; attempt <= 3; attempt++) {
        try {
            [championData, champion2Data] = await Promise.all([
                getLolalyticsQwikChampion(
                    version,
                    champion.id,
                    undefined,
                    undefined,
                    undefined,
                    tier,
                ),
                getLolalyticsQwikChampion2(
                    version,
                    champion.id,
                    undefined,
                    tier,
                ),
            ]);
        } catch (e) {
            if (e instanceof SourceUnavailable) throw e;
            console.log(`No data for ${champion.id} (main role)`, e);
            return undefined;
        }

        // lolalytics occasionally serves a 200 response with the stats
        // payload stripped out under load; back off and retry a couple
        // times before treating the champion as genuinely unavailable.
        if (championData.skill6) break;
        if (attempt < 3) {
            console.log(
                `Empty response for ${champion.id}, retrying (${attempt}/3)`,
            );
            await new Promise((resolve) => setTimeout(resolve, 3000));
        }
    }

    // If data is not available, give up
    if (!championData!.skill6) {
        return undefined;
    }

    const mainRole = championData.header.lane as LolalyticsRole;
    const remainingRoles = LOLALYTICS_ROLES.filter(
        (role) => role !== championData.header.lane,
    );

    const rolePromises = remainingRoles.map((role) =>
        Promise.all([
            getLolalyticsQwikChampion(
                version,
                champion.id,
                role,
                undefined,
                undefined,
                tier,
            ),
            getLolalyticsQwikChampion2(version, champion.id, role, tier),
        ]),
    );
    const roleDataResults = await Promise.allSettled(rolePromises);

    let roleData = roleDataResults.map((result, i) => {
        if (result.status === "fulfilled") {
            return [remainingRoles[i], result.value] as const;
        }

        if (result.reason instanceof SourceUnavailable) throw result.reason;
        console.log(
            `No data for ${champion.id} in role ${remainingRoles[i]}`,
            result.reason,
        );

        return [remainingRoles[i], undefined] as const;
    });
    roleData = [[mainRole, [championData, champion2Data]], ...roleData];

    // tags and attackRange are Riot's raw shape; they are published under
    // `attributes` instead, so they must not leak in twice.
    const { tags: _tags, attackRange: _attackRange, ...championIdentity } = champion;

    const model: ChampionData = {
        ...championIdentity,
        statsByRole: Object.fromEntries(
            roleData.map(([role, data]) => {
                if (!data || data[0].header.n === 0) {
                    return [getRoleFromString(role), defaultChampionRoleData()];
                }

                const [championData, champion2Data] = data;

                const championRoleData: ChampionRoleData = {
                    games: championData.header.n,
                    wins: Math.round(
                        (championData.header.n * championData.header.wr) / 100,
                    ),
                    tier: championData.header.tier,
                    matchup: Object.fromEntries(
                        LOLALYTICS_ROLES.map((role) => {
                            const data = championData.enemy[role];
                            if (!data) {
                                console.log(championData);
                            }

                            return [
                                getRoleFromString(role),
                                Object.fromEntries(
                                    data.map((d) => {
                                        const [
                                            championKey,
                                            winRate,
                                            ,
                                            ,
                                            ,
                                            games,
                                        ] = d;
                                        const matchup: ChampionMatchupData = {
                                            championKey: championKey.toString(),
                                            games,
                                            wins: games * (winRate / 100),
                                        };

                                        return [d[0], matchup];
                                    }),
                                ),
                            ];
                        }),
                    ) as Record<Role, Record<string, ChampionMatchupData>>,
                    synergy: Object.fromEntries(
                        LOLALYTICS_ROLES.filter((r) => r !== role).map(
                            (synergyRole) => {
                                const data = champion2Data.team[synergyRole]!;

                                return [
                                    getRoleFromString(synergyRole),
                                    Object.fromEntries(
                                        data.map((d) => {
                                            const [
                                                championKey,
                                                winRate,
                                                ,
                                                ,
                                                ,
                                                games,
                                            ] = d;
                                            const synergy: ChampionSynergyData =
                                                {
                                                    championKey:
                                                        championKey.toString(),
                                                    games,
                                                    wins:
                                                        games * (winRate / 100),
                                                };

                                            return [d[0], synergy];
                                        }),
                                    ),
                                ];
                            },
                        ),
                    ) as Record<Role, Record<string, ChampionSynergyData>>,
                    damageProfile: championData.header.damage,
                    statsByTime: Array.from({ length: 5 }).map((_, i) => {
                        if (i === 0) {
                            return {
                                games:
                                    championData.sidebar.time.time[1] +
                                    championData.sidebar.time.time[2],
                                wins:
                                    championData.sidebar.time.timeWin[1] +
                                    championData.sidebar.time.timeWin[2],
                            };
                        } else if (i === 4) {
                            return {
                                games:
                                    championData.sidebar.time.time[5] +
                                    championData.sidebar.time.time[6],
                                wins:
                                    championData.sidebar.time.timeWin[5] +
                                    championData.sidebar.time.timeWin[6],
                            };
                        } else {
                            return {
                                games: championData.sidebar.time.time[i + 2],
                                wins: championData.sidebar.time.timeWin[i + 2],
                            };
                        }
                    }),
                };

                return [getRoleFromString(role), championRoleData];
            }),
        ) as Record<Role, ChampionRoleData>,
    };

    return model;
}

/*
Matchup stats are vs champions of every rank, not just the rank of the player
We try to fix this by getting the data of the matchup for the other champion
And then use the average of the two.
*/
// export function distributeMatchupWinrates(
//     dataset: Dataset
// ) {
//     for (const championKey of Object.keys(dataset)) {
//         const champion = dataset[championKey];
//         for (const role of Object.keys(champion.statsByRole)) {
//             const roleStats = champion.statsByRole[role as Role];

//             for (const matchupRole of Object.keys(roleStats.matchup)) {
//                 const matchup = roleStats.matchup[matchupRole as Role];
//                 for (const matchupChampion of Object.keys(matchup)) {
//                     const matchupChampionStats = matchup[matchupChampion];

//                     const reverseMatchupStats =
//                         dataset[matchupChampion].statsByRole[
//                             matchupRole as Role
//                         ].matchup[role as Role][championKey];

//                     if (!reverseMatchupStats) continue;

//                     matchupChampionStats.games =
//                         (matchupChampionStats.games +
//                             reverseMatchupStats.games) /
//                         2;
//                     matchupChampionStats.wins =
//                         (matchupChampionStats.wins + reverseMatchupStats.wins) /
//                         2;
//                 }
//             }
//         }
//     }
// }
