import "dotenv/config";
import { getChampionDataFromLolalytics } from "./lolalytics";
import {
    deleteDatasetMatchupSynergyData,
    type Dataset,
    removeRankBias,
} from "@draftgap/core/src/models/dataset/Dataset";
import type { ItemData } from "@draftgap/core/src/models/dataset/ItemData";
import type {
    RuneData,
    RunePathData,
} from "@draftgap/core/src/models/dataset/RuneData";
import { storeDataset } from "./storage/storage";
import { getChampionsChangedThisPatch } from "./patch-changes";
import { estimatePriorGames } from "@draftgap/core/src/risk/empirical-prior";
import {
    getVersions,
    getChampions,
    getRunes,
    getItems,
    type RiotRunePath,
    type RiotItem,
    type RiotChampion,
    getSummonerSpells,
    type RiotSummonerSpell,
} from "./riot";
import type { SummonerSpellData } from "@draftgap/core/src/models/dataset/SummonerSpellData";
import {
    EloBracket,
    isEloBracket,
} from "@draftgap/core/src/models/rank/elo-bracket";

const BATCH_SIZE = 5;

/** A champion just released may have no data yet; more missing is a fault. */
const MAX_MISSING_CHAMPIONS = 2;

// TODO: Move to Riot API if exists?
const STAT_SHARD_DATA = {
    5001: {
        id: 5001,
        key: "HealthScaling",
        name: "Health Scaling",
        positions: [
            { slot: 1, index: 2 },
            { slot: 2, index: 2 },
        ],
    },
    5005: {
        id: 5005,
        key: "AttackSpeed",
        name: "Attack Speed",
        positions: [{ slot: 0, index: 1 }],
    },
    5007: {
        id: 5007,
        key: "CDRScaling",
        name: "Ability Haste",
        positions: [{ slot: 0, index: 2 }],
    },
    5008: {
        id: 5008,
        key: "AdaptiveForce",
        name: "Adaptive Force",
        positions: [
            { slot: 0, index: 0 },
            { slot: 1, index: 0 },
        ],
    },
    5010: {
        id: 5010,
        key: "MovementSpeed",
        name: "Move Speed",
        positions: [{ slot: 1, index: 1 }],
    },
    5011: {
        id: 5011,
        key: "Health",
        name: "Health",
        positions: [{ slot: 2, index: 0 }],
    },
    5013: {
        id: 5013,
        key: "TenacityAndSlowResist",
        name: "Tenacity and Slow Resist",
        positions: [{ slot: 2, index: 1 }],
    },
};

/**
 * `--elo emerald_plus` (or a comma-separated list) builds those brackets only,
 * which is what the app's sync button asks for: one bracket is half the time.
 */
function bracketsToBuild(): readonly EloBracket[] {
    const flag = process.argv.indexOf("--elo");
    if (flag < 0) return EloBracket;

    const wanted = (process.argv[flag + 1] ?? "").split(",");
    const brackets = wanted.filter(isEloBracket);
    if (brackets.length === 0) {
        throw new Error(`Unknown elo bracket: ${wanted.join(",")}`);
    }
    return brackets;
}

async function main() {
    const brackets = bracketsToBuild();
    const currentVersion = (await getVersions())[0];
    console.log("Patch:", currentVersion);

    const [championsData, runes, items, summonerSpells, championsDataCn] =
        await Promise.all([
            getChampions(currentVersion),
            getRunes(currentVersion),
            getItems(currentVersion),
            getSummonerSpells(currentVersion),
            getChampions(currentVersion, "zh_CN"),
        ]);

    const champions = championsData.map((c) => ({
        ...c,
        i18n: {
            zh_CN: {
                name: championsDataCn.find((c2) => c2.key === c.key)?.name,
            },
        },
    }));

    // A champion changed in this patch is a different champion from the one the
    // 30-day window measured, so the analysis should lean on its history less.
    const changedChampions = await getChampionsChangedThisPatch(currentVersion);

    for (const eloBracket of brackets) {
        console.log("Building dataset for elo bracket", eloBracket);

        const datasetCurrentPatch = await getDataset(
            currentVersion,
            champions,
            runes,
            items,
            summonerSpells,
            eloBracket,
            changedChampions,
        );
        const dataset30days = await getDataset(
            "30",
            champions,
            runes,
            items,
            summonerSpells,
            eloBracket,
            changedChampions,
        );

        // How much to trust duo and matchup data is a property of the meta, so
        // it is measured here and shipped with the data rather than hardcoded
        // in the client. Must run before the matchup data is stripped out.
        const { priorGames, laneMatchup, crossMatchup, duo } =
            estimatePriorGames(dataset30days);
        dataset30days.priorGames = priorGames;
        datasetCurrentPatch.priorGames = priorGames;

        console.log(
            `Prior games for ${eloBracket}: lane matchup ${priorGames.laneMatchup ?? "n/a"}, cross matchup ${priorGames.crossMatchup ?? "n/a"}, duo ${priorGames.duo ?? "n/a"}`,
        );
        for (const [label, estimate] of [
            ["lane matchup", laneMatchup],
            ["cross matchup", crossMatchup],
            ["duo", duo],
        ] as const) {
            if (!estimate) {
                console.log(`  ${label}: no signal above the noise`);
                continue;
            }
            console.log(
                `  ${label}: true spread ${estimate.trueSpread.toFixed(1)} rating points, ${(estimate.signalShare * 100).toFixed(1)}% of the observed spread is real (${estimate.cells} cells)`,
            );
        }

        deleteDatasetMatchupSynergyData(datasetCurrentPatch);

        await storeDataset(datasetCurrentPatch, {
            name: `${eloBracket}/current-patch`,
        });
        await storeDataset(dataset30days, { name: `${eloBracket}/30-days` });
    }
}

function riotRunesToRuneData(runes: RiotRunePath[]) {
    const data = {
        runeData: Object.fromEntries(
            runes
                .map((path) => {
                    return path.slots.map((slot, slotIndex) =>
                        slot.runes.map(
                            (r, i) =>
                                [
                                    r.id,
                                    {
                                        id: r.id,
                                        key: r.key,
                                        name: r.name,
                                        pathId: path.id,
                                        icon: r.icon,
                                        slot: slotIndex,
                                        index: i,
                                    } satisfies RuneData,
                                ] as const,
                        ),
                    );
                })
                .flat()
                .flat(),
        ),
        runePathData: Object.fromEntries(
            runes.map(
                (r) =>
                    [
                        r.id,
                        {
                            id: r.id,
                            key: r.key,
                            name: r.name,
                            icon: r.icon,
                        } satisfies RunePathData,
                    ] as const,
            ),
        ),
        statShardData: STAT_SHARD_DATA,
    } satisfies Pick<Dataset, "runeData" | "runePathData" | "statShardData">;

    return data;
}

function riotItemsToItemData(
    items: Record<string, RiotItem>,
): Record<number, ItemData> {
    return Object.fromEntries(
        Object.entries(items).map(
            ([id, item]) =>
                [
                    id,
                    {
                        id: parseInt(id),
                        name: item.name,
                        gold: item.gold.total,
                    },
                ] as const,
        ),
    );
}

function riotSummonerSpellsToSummonerSpellData(
    summonerSpells: Record<string, RiotSummonerSpell>,
): Record<string, SummonerSpellData> {
    return Object.fromEntries(
        Object.entries(summonerSpells).map(
            ([id, spell]) =>
                [
                    spell.key,
                    {
                        id,
                        key: +spell.key,
                        name: spell.name,
                    },
                ] as const,
        ),
    );
}

async function getDataset(
    version: string,
    champions: RiotChampion[],
    runes: RiotRunePath[],
    items: Record<string, RiotItem>,
    summonerSpells: Record<string, RiotSummonerSpell>,
    eloBracket: EloBracket,
    changedChampions?: Set<string>,
) {
    console.log("Getting dataset for version", version);
    const dataset: Dataset = {
        version: version,
        date: new Date().toISOString(),
        championData: {},
        ...riotRunesToRuneData(runes),
        itemData: riotItemsToItemData(items),
        summonerSpellData:
            riotSummonerSpellsToSummonerSpellData(summonerSpells),
    };

    for (let i = 0; i < champions.length; i += BATCH_SIZE) {
        console.log(
            `Processing batch ${i / BATCH_SIZE} of ${Math.ceil(
                champions.length / BATCH_SIZE,
            )}`,
        );
        const batch = champions.slice(i, i + BATCH_SIZE);
        const championData = await Promise.all(
            batch.map(
                async (champion) =>
                    [
                        champion,
                        await getChampionDataFromLolalytics(
                            version,
                            champion,
                            eloBracket,
                        ),
                    ] as const,
            ),
        );

        for (const [c, champion] of championData) {
            if (!champion) {
                console.log(
                    "Skipping champion " +
                        c.name +
                        " as it lolalytics has no data for it",
                );
                continue;
            }

            dataset.championData[champion.key] = {
                ...champion,
                // Class and range come from Riot, not from lolalytics, and let
                // the client reason about team structure without hardcoding
                // what each champion is.
                attributes: {
                    tags: c.tags,
                    attackRange: c.attackRange,
                    changedThisPatch: changedChampions?.has(c.key),
                },
            };
        }
    }

    // Better yesterday's data than today's with holes in it
    const missing = champions.filter((c) => !dataset.championData[c.key]);
    if (missing.length > MAX_MISSING_CHAMPIONS) {
        throw new Error(
            `${missing.length} champions missing, nothing published: ${missing.map((c) => c.name).join(", ")}`,
        );
    }

    removeRankBias(dataset);

    return dataset;
}

main();
