import { transferableShare } from "../draft/pickrate";
import {
    PartialBuildDataset,
    Skill,
    SkillOrder,
} from "../models/build/BuildDataset";
import { Dataset } from "../models/dataset/Dataset";
import { BuildAnalysisResult } from "./analysis";
import { EntityAnalysisResult, EntityStats } from "./entity-analysis";

/**
 * A choice against the one most players make in the same slot.
 *
 * Measured in November 2026 on three bottom-lane drafts (23 blocks of the
 * builds view), ranking by winrate put a rare choice first in 17 blocks, and
 * only 2 of those first choices stood clear of the others: rare choices have
 * few games, and are made in the games that call for them. So a choice is
 * read against the common one, a lead counts only beyond its noise, and a
 * rare choice's lead is discounted the way the draft table discounts a rare
 * pick (`transferableShare`).
 */
export type ChoiceComparison = {
    /** Rating over the reference; a lead is discounted by its pickrate */
    delta: number;
    /** Standard error of the gap to the reference, before any discount */
    stdError: number;
    /** The choice most players make in this slot */
    isReference: boolean;
    /**
     * `delta` within twice the uncertainty: not told apart from the
     * reference. A rare choice's lead is tested after its discount, so it has
     * to stand out by what would carry over, not by what its few players got.
     */
    tied: boolean;
};

/**
 * Compares every choice of one slot (first item, boots, keystone...) to the
 * most played one. `totalGames` is what a pickrate is read against.
 */
export function compareChoices(
    results: Record<string, EntityAnalysisResult>,
    stats: Record<string, EntityStats>,
    totalGames: number,
    halfPickrate: number,
) {
    const ids = Object.keys(results).filter((id) => stats[id]?.games > 0);
    const comparisons: Record<string, ChoiceComparison> = {};
    if (ids.length === 0) return comparisons;

    const reference = ids.reduce((best, id) =>
        stats[id].games > stats[best].games ? id : best,
    );
    const ref = results[reference];

    for (const id of ids) {
        if (id === reference) {
            comparisons[id] = {
                delta: 0,
                stdError: 0,
                isReference: true,
                tied: false,
            };
            continue;
        }
        const r = results[id];
        const raw = r.totalRating - ref.totalRating;
        const stdError = Math.hypot(r.stdError, ref.stdError);
        const share =
            raw > 0
                ? transferableShare(
                      totalGames > 0 ? stats[id].games / totalGames : 0,
                      halfPickrate,
                  )
                : 1;
        const delta = raw * share;
        comparisons[id] = {
            delta,
            stdError,
            isReference: false,
            tied: Math.abs(delta) < 2 * stdError,
        };
    }

    return comparisons;
}

function sumGames(stats: Record<string, EntityStats>) {
    return Object.values(stats).reduce((sum, s) => sum + s.games, 0);
}

/** Splits a record by a key, e.g. runes by path and slot. */
function groupBy<T>(record: Record<string, T>, keyOf: (id: string) => string) {
    const groups = new Map<string, Record<string, T>>();
    for (const [id, value] of Object.entries(record)) {
        const key = keyOf(id);
        if (!groups.has(key)) groups.set(key, {});
        groups.get(key)![id] = value;
    }
    return [...groups.values()];
}

/**
 * Every block of the builds view compared to its reference. A rune competes
 * with the runes of its slot in its path, except keystones, which compete
 * across paths; pickrates are read against the champion's games, except for
 * the n-th item and the skill levels, read against that slot's games.
 */
export function compareBuild(
    dataset: Dataset,
    partialBuildDataset: PartialBuildDataset,
    analysis: BuildAnalysisResult,
    halfPickrate: number,
) {
    const games = partialBuildDataset.games;
    const compare = (
        results: Record<string, EntityAnalysisResult>,
        stats: Record<string, EntityStats>,
        totalGames = games,
    ) => compareChoices(results, stats, totalGames, halfPickrate);

    const runeSlot = (id: string) => {
        const rune = dataset.runeData[Number(id)];
        if (!rune) return "unknown";
        return rune.slot === 0 ? "keystone" : `${rune.pathId}:${rune.slot}`;
    };
    const compareRunes = (
        results: Record<string, EntityAnalysisResult>,
        stats: Record<string, EntityStats>,
    ) =>
        Object.assign(
            {},
            ...groupBy(results, runeSlot).map((group) => compare(group, stats)),
        ) as Record<string, ChoiceComparison>;

    const { items, runes, skills, summonerSpells } = partialBuildDataset;

    return {
        items: {
            boots: compare(analysis.items.boots, items.boots),
            startingSets: compare(
                analysis.items.startingSets,
                items.startingSets,
            ),
            statsByOrder: analysis.items.statsByOrder.map((results, order) =>
                compare(
                    results,
                    items.statsByOrder[order] ?? {},
                    sumGames(items.statsByOrder[order] ?? {}),
                ),
            ),
        },
        summonerSpells: compare(analysis.summonerSpells, summonerSpells),
        skills: {
            order: compare(
                analysis.skills.order,
                skills.order,
                sumGames(skills.order),
            ) as Record<SkillOrder, ChoiceComparison>,
            levels: analysis.skills.levels.map(
                (results, level) =>
                    compare(
                        results,
                        skills.level[level] ?? {},
                        sumGames(skills.level[level] ?? {}),
                    ) as Record<Skill, ChoiceComparison>,
            ),
        },
        runes: {
            primary: compareRunes(analysis.runes.primary, runes.primary),
            secondary: compareRunes(analysis.runes.secondary, runes.secondary),
            shards: {
                offense: compare(
                    analysis.runes.shards.offense,
                    runes.shards.offense,
                ),
                defense: compare(
                    analysis.runes.shards.defense,
                    runes.shards.defense,
                ),
                flex: compare(analysis.runes.shards.flex, runes.shards.flex),
            },
        },
    };
}

export type BuildComparison = ReturnType<typeof compareBuild>;
