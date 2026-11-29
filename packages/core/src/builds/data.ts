import { FetchQueryOptions, QueryClient } from "@tanstack/query-core";
import {
    extractData,
    type QwikLolalyticsData,
} from "../../../../apps/dataset/src/lolalytics/qwik";
import {
    LOLALYTICS_ROLES,
    LolalyticsRole,
} from "../../../../apps/dataset/src/lolalytics/roles";
import { Role } from "../models/Role";
import {
    FullBuildDataset,
    ItemsBuildData,
    PartialBuildDataset,
    RunesBuildData,
    Skill,
    SkillOrder,
    SkillsBuildData,
    SummonerSpellsBuildData,
} from "../models/build/BuildDataset";
import { Dataset } from "../models/dataset/Dataset";
import { EloBracket } from "../models/rank/elo-bracket";
import { EntityStats } from "./entity-analysis";

/** One lolalytics build page: a champion in a lane, optionally against one opponent. */
export type LolalyticsBuildRequest = {
    /** Champion id as lolalytics spells it, e.g. `kaisa` or `wukong` */
    champion: string;
    lane: LolalyticsRole;
    tier: EloBracket;
    /** `16.23` for a patch, `30` for the last 30 days */
    patch: string;
    vs?: string;
    vsLane?: LolalyticsRole;
};

/**
 * Fetches and parses one build page, or resolves to undefined when lolalytics
 * has no page for it (a matchup nobody plays). The page itself cannot be
 * fetched from here: it does not answer other origins.
 */
export type LolalyticsBuildFetcher = (
    request: LolalyticsBuildRequest,
) => Promise<QwikLolalyticsData | undefined>;

/** The page path, the same one the desktop app builds on its side. */
export function lolalyticsBuildPath(request: LolalyticsBuildRequest) {
    const params = new URLSearchParams({
        lane: request.lane,
        tier: request.tier,
        patch: request.patch,
    });
    if (request.vs && request.vsLane) {
        params.append("vslane", request.vsLane);
        return `/lol/${request.champion}/vs/${request.vs}/build/?${params}`;
    }
    return `/lol/${request.champion}/build/?${params}`;
}

/**
 * The stats a build page carries, read from the state embedded in its HTML.
 * A matchup page has no `enemy` field, so the root is found by what every
 * build page has instead.
 */
export function parseLolalyticsBuildPage(html: string) {
    return extractData(
        html,
        (obj) =>
            obj != undefined &&
            obj["analysed"] !== undefined &&
            obj["avgWr"] !== undefined &&
            obj["header"] !== undefined &&
            obj["runes"] !== undefined,
    );
}

/** The champion's id in lolalytics URLs, from its Riot id. */
export function lolalyticsChampionId(dataset: Dataset, championKey: string) {
    const id = dataset.championData[championKey]?.id.toLowerCase();
    return id === "monkeyking" ? "wukong" : id;
}

/** `[wins, games]` from a winrate in percent and a number of games. */
function stats(winratePercent: number, games: number) {
    return {
        wins: Math.round(games * (winratePercent / 100)),
        games,
    } satisfies EntityStats;
}

function getRunesBuildData(dataset: Dataset, championData: QwikLolalyticsData) {
    const runes: RunesBuildData = {
        primary: {},
        secondary: {},
        shards: {
            offense: {},
            defense: {},
            flex: {},
        },
    };

    for (const [rawId, runesArray] of Object.entries(
        championData.runes?.stats ?? {},
    )) {
        // Rune or Shard ID
        const runeId = parseInt(rawId);
        // Whether this shard is in the flex slot (slot 1)
        const isFlexShard = rawId.at(-1) === "f";

        // [pickrate, winrate, games], once as primary then once as secondary
        for (const [i, rune] of runesArray.entries()) {
            const [, winRate, games] = rune;
            // Listed but never taken: no winrate to read
            if (!(games > 0)) continue;
            const chosenAsSecondary = i === 1;
            const runeStats = stats(winRate, games);

            if (dataset.runeData[runeId]) {
                if (chosenAsSecondary) {
                    runes.secondary[runeId] = runeStats;
                } else {
                    runes.primary[runeId] = runeStats;
                }
            } else if (dataset.statShardData[runeId]) {
                if (isFlexShard) {
                    runes.shards.flex[runeId] = runeStats;
                    continue;
                }
                const slot = dataset.statShardData[runeId].positions.find(
                    (p) => p.slot !== 1,
                )?.slot;
                if (slot === 0) {
                    runes.shards.offense[runeId] = runeStats;
                } else if (slot === 2) {
                    runes.shards.defense[runeId] = runeStats;
                }
            }
            // A rune Riot no longer lists (a removed one still in the 30
            // days) is left out rather than failing the whole build
        }
    }

    return runes;
}

function getItemsBuildData(championData: QwikLolalyticsData) {
    const oneToFive = [1, 2, 3, 4, 5] as const;

    const items: ItemsBuildData = {
        boots: {},
        startingSets: {},
        sets: {},
        statsByOrder: oneToFive.map(() => ({})),
    };

    // [id, winrate, pickrate, games, time]
    const parseItem = (itemData: number[]) =>
        [itemData[0], stats(itemData[1], itemData[3])] as const;

    // ["1086_2003_2003", winrate, pickrate, games]
    const parseSet = (setData: (number | string)[]) => {
        const setItems = String(setData[0])
            .split("_")
            .map((id) => parseInt(id));
        return [
            setItems,
            stats(Number(setData[1]), Number(setData[3])),
        ] as const;
    };

    // Boots
    for (const itemData of championData.boots ?? []) {
        const [id, itemStats] = parseItem(itemData);
        // Skip no boots, magical footwear and base boots.
        if ([9999, 2422, 1001].includes(id)) {
            continue;
        }
        items.boots[id] = itemStats;
    }

    // Starting items
    for (const setData of championData.startSet ?? []) {
        const [setItems, setStats] = parseSet(setData);
        items.startingSets[setItems.sort().join("_")] = setStats;
    }

    // Items
    for (const n of oneToFive) {
        const order = n - 1;
        for (const itemData of championData[`item${n}`] ?? []) {
            const [id, itemStats] = parseItem(itemData);
            items.statsByOrder[order][id] = itemStats;
        }
    }

    return items;
}

function getSummonerSpellsBuildData(championData: QwikLolalyticsData) {
    const summonerSpells = {} as SummonerSpellsBuildData;

    // ["4_21", winrate, pickrate, games]
    for (const spellSetData of championData.spells ?? []) {
        // Sort the spell set so that the order of the spells doesn't matter.
        const spellSetNormalized = String(spellSetData[0])
            .split("_")
            .sort()
            .join("_");
        summonerSpells[spellSetNormalized] = stats(
            Number(spellSetData[1]),
            Number(spellSetData[3]),
        );
    }

    return summonerSpells;
}

function getSkillsBuildData(championData: QwikLolalyticsData) {
    const skills = {
        order: {},
        level: [],
    } as unknown as SkillsBuildData;

    // ["QEW", winrate, pickrate, games]
    for (const skillOrderData of championData.skillOrder ?? []) {
        skills.order[skillOrderData[0] as SkillOrder] = stats(
            Number(skillOrderData[1]),
            Number(skillOrderData[3]),
        );
    }

    // Per level, [winrate, pickrate, games] for Q, W, E then R
    skills.level = (championData.skillEarly ?? []).map((level) => {
        const bySkill = {} as Record<Skill, EntityStats>;
        level.forEach((skillData, i) => {
            const skill = (["Q", "W", "E", "R"] as const)[i];
            if (skill) bySkill[skill] = stats(skillData[0], skillData[2]);
        });
        return bySkill;
    });

    return skills;
}

function buildDataFromLolalytics(
    dataset: Dataset,
    championData: QwikLolalyticsData,
) {
    return {
        ...stats(championData.header.wr, championData.header.n),
        runes: getRunesBuildData(dataset, championData),
        items: getItemsBuildData(championData),
        summonerSpells: getSummonerSpellsBuildData(championData),
        skills: getSkillsBuildData(championData),
    };
}

/**
 * lolalytics occasionally serves a page with the stats stripped out under
 * load, the same check as the dataset pipeline.
 */
function hasBuildData(data: QwikLolalyticsData | undefined) {
    return data?.header?.n !== undefined && data.skill6 !== undefined;
}

function buildPageOptions(
    fetchPage: LolalyticsBuildFetcher,
    request: LolalyticsBuildRequest,
) {
    return {
        queryKey: ["lolalytics", "build", request],
        queryFn: async () => (await fetchPage(request)) ?? null,
        staleTime: 1000 * 60 * 60, // 1 hour
    } satisfies FetchQueryOptions;
}

export async function fetchBuildData(
    queryClient: QueryClient,
    fetchPage: LolalyticsBuildFetcher,
    dataset: Dataset,
    tier: EloBracket,
    championKey: string,
    role: Role,
    opponentTeamComp: Map<Role, string>,
) {
    const champion = lolalyticsChampionId(dataset, championKey);
    if (!champion) throw new Error("Unknown champion " + championKey);

    const lane = LOLALYTICS_ROLES[role];
    // convert patch from 13.7.1 to 13.7
    const patch = dataset.version.split(".").slice(0, 2).join(".");
    const page = (request: Partial<LolalyticsBuildRequest>) =>
        queryClient.fetchQuery(
            buildPageOptions(fetchPage, {
                champion,
                lane,
                tier,
                patch,
                ...request,
            }),
        );

    const matchupPages = [...opponentTeamComp.entries()].map(
        async ([opponentRole, opponentChampionKey]) => {
            const vs = lolalyticsChampionId(dataset, opponentChampionKey);
            if (!vs) return undefined;
            // A matchup page that fails or comes back empty only loses that
            // matchup, not the build
            const data = await page({
                patch: "30",
                vs,
                vsLane: LOLALYTICS_ROLES[opponentRole],
            }).catch(() => null);
            if (!data || !hasBuildData(data)) return undefined;
            return {
                championKey: opponentChampionKey,
                role: opponentRole,
                ...buildDataFromLolalytics(dataset, data),
            };
        },
    );

    const [patchData, thirtyDaysData, ...matchups] = await Promise.all([
        page({}),
        page({ patch: "30" }),
        ...matchupPages,
    ]);
    if (!patchData || !hasBuildData(patchData)) {
        throw new Error(`No build data for ${champion} ${lane} on ${patch}`);
    }
    if (!thirtyDaysData || !hasBuildData(thirtyDaysData)) {
        throw new Error(`No build data for ${champion} ${lane} over 30 days`);
    }

    const partialDataset: PartialBuildDataset = {
        championKey,
        role,
        ...buildDataFromLolalytics(dataset, patchData),
    };

    const fullDataset: FullBuildDataset = {
        championKey,
        role,
        ...buildDataFromLolalytics(dataset, thirtyDaysData),
        matchups: matchups.filter((m) => m !== undefined),
    };

    return [partialDataset, fullDataset] as const;
}
