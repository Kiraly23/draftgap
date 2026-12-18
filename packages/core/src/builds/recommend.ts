import { PartialBuildDataset } from "../models/build/BuildDataset";
import { RuneData } from "../models/dataset/RuneData";
import { BuildComparison, ChoiceComparison } from "./compare";

/** A choice is only worth recommending when at least this share of its block makes it. */
export const MIN_SHARE = 0.01;

export type RecommendedChoice = {
    id: string;
    /** Gap to the most played choice of the block, 0 for that one */
    delta: number;
    isReference: boolean;
    /** The most played choice of the block */
    referenceId: string;
};

export type RecommendedBuild = {
    runes?: {
        primaryPath: number;
        keystone: RecommendedChoice;
        primary: RecommendedChoice[];
        secondaryPath?: number;
        secondary: RecommendedChoice[];
        shards: {
            offense?: RecommendedChoice;
            flex?: RecommendedChoice;
            defense?: RecommendedChoice;
        };
    };
    summonerSpells?: RecommendedChoice;
    startingSet?: RecommendedChoice;
    skillOrder?: RecommendedChoice;
    boots?: RecommendedChoice;
    items: RecommendedChoice[];
};

type Games = Record<string, { games: number } | undefined>;

/**
 * One choice of a block: the most played, unless another stands clear of it
 * (a lead beyond the noise, already discounted by its pickrate) and at least
 * 1% of the block makes it; then the best such lead. Choices in `exclude`
 * (an item already bought) are skipped: when the reference is one of them,
 * the most played of the rest takes its place.
 */
export function pickChoice(
    comparisons: Record<string, ChoiceComparison>,
    stats: Games,
    exclude: Set<string> = new Set(),
): RecommendedChoice | undefined {
    const ids = Object.keys(comparisons).filter(
        (id) => (stats[id]?.games ?? 0) > 0,
    );
    if (ids.length === 0) return undefined;

    const total = ids.reduce((sum, id) => sum + stats[id]!.games, 0);
    const referenceId =
        ids.find((id) => comparisons[id].isReference) ??
        ids.reduce((best, id) =>
            stats[id]!.games > stats[best]!.games ? id : best,
        );

    const candidates = ids.filter((id) => !exclude.has(id));
    if (candidates.length === 0) return undefined;

    // The reference already bought: gaps were measured against it, so they
    // say nothing about what is left; take the most played of the rest
    if (!candidates.includes(referenceId)) {
        const id = candidates.reduce((best, id) =>
            stats[id]!.games > stats[best]!.games ? id : best,
        );
        return { id, delta: 0, isReference: true, referenceId: id };
    }

    const leads = candidates.filter((id) => {
        const c = comparisons[id];
        return (
            !c.isReference &&
            !c.tied &&
            c.delta > 0 &&
            stats[id]!.games / total >= MIN_SHARE
        );
    });

    if (leads.length > 0) {
        const id = leads.reduce((best, id) =>
            comparisons[id].delta > comparisons[best].delta ? id : best,
        );
        return {
            id,
            delta: comparisons[id].delta,
            isReference: false,
            referenceId,
        };
    }

    return { id: referenceId, delta: 0, isReference: true, referenceId };
}

function only<T>(record: Record<string, T>, keep: (id: string) => boolean) {
    return Object.fromEntries(
        Object.entries(record).filter(([id]) => keep(id)),
    ) as Record<string, T>;
}

function recommendRunes(
    runeData: Record<number, RuneData>,
    stats: PartialBuildDataset["runes"],
    comparison: BuildComparison["runes"],
): RecommendedBuild["runes"] {
    const runeOf = (id: string) => runeData[Number(id)];

    const keystone = pickChoice(
        only(comparison.primary, (id) => runeOf(id)?.slot === 0),
        stats.primary,
    );
    if (!keystone) return undefined;
    const primaryPath = runeOf(keystone.id).pathId;

    const rowsOf = (
        pathId: number,
        comparisons: Record<string, ChoiceComparison>,
        games: Games,
    ) =>
        [1, 2, 3]
            .map((slot) =>
                pickChoice(
                    only(
                        comparisons,
                        (id) =>
                            runeOf(id)?.pathId === pathId &&
                            runeOf(id)?.slot === slot,
                    ),
                    games,
                ),
            )
            .filter((c): c is RecommendedChoice => c !== undefined);

    const primary = rowsOf(primaryPath, comparison.primary, stats.primary);

    // The secondary path most played alongside, then its two most played rows
    const gamesByPath = new Map<number, number>();
    for (const [id, s] of Object.entries(stats.secondary)) {
        const pathId = runeOf(id)?.pathId;
        if (pathId === undefined || pathId === primaryPath) continue;
        gamesByPath.set(pathId, (gamesByPath.get(pathId) ?? 0) + s.games);
    }
    const secondaryPath = [...gamesByPath.entries()]
        .filter(([, g]) => g > 0)
        .sort((a, b) => b[1] - a[1])[0]?.[0];
    const secondary =
        secondaryPath === undefined
            ? []
            : rowsOf(secondaryPath, comparison.secondary, stats.secondary)
                  .sort(
                      (a, b) =>
                          (stats.secondary[b.id]?.games ?? 0) -
                          (stats.secondary[a.id]?.games ?? 0),
                  )
                  .slice(0, 2)
                  .sort((a, b) => runeOf(a.id).slot - runeOf(b.id).slot);

    return {
        primaryPath,
        keystone,
        primary,
        secondaryPath,
        secondary,
        shards: {
            offense: pickChoice(
                comparison.shards.offense,
                stats.shards.offense,
            ),
            flex: pickChoice(comparison.shards.flex, stats.shards.flex),
            defense: pickChoice(
                comparison.shards.defense,
                stats.shards.defense,
            ),
        },
    };
}

/** The build to copy: one choice per block, consistent across blocks. */
export function recommendBuild(
    runeData: Record<number, RuneData>,
    stats: PartialBuildDataset,
    comparison: BuildComparison,
): RecommendedBuild {
    const boots = pickChoice(comparison.items.boots, stats.items.boots);

    const taken = new Set<string>(boots ? [boots.id] : []);
    const items: RecommendedChoice[] = [];
    for (let order = 0; order < 3; order++) {
        const choice = pickChoice(
            comparison.items.statsByOrder[order] ?? {},
            stats.items.statsByOrder[order] ?? {},
            taken,
        );
        if (!choice) break;
        items.push(choice);
        taken.add(choice.id);
    }

    return {
        runes: recommendRunes(runeData, stats.runes, comparison.runes),
        summonerSpells: pickChoice(
            comparison.summonerSpells,
            stats.summonerSpells,
        ),
        startingSet: pickChoice(
            comparison.items.startingSets,
            stats.items.startingSets,
        ),
        skillOrder: pickChoice(comparison.skills.order, stats.skills.order),
        boots,
        items,
    };
}

export type BuildChange = {
    block:
        | "keystone"
        | "primary"
        | "secondary"
        | "shard"
        | "summonerSpells"
        | "startingSet"
        | "skillOrder"
        | "boots"
        | "item";
    choice: RecommendedChoice;
    /** Which of its kind: the n-th item, or the shard row (offense, flex, defense) */
    index?: number;
};

/** The choices of the build that differ from the most played one. */
export function buildChanges(build: RecommendedBuild): BuildChange[] {
    const all: (Omit<BuildChange, "choice"> & {
        choice: RecommendedChoice | undefined;
    })[] = [
        { block: "keystone", choice: build.runes?.keystone },
        ...(build.runes?.primary ?? []).map((choice) => ({
            block: "primary" as const,
            choice,
        })),
        ...(build.runes?.secondary ?? []).map((choice) => ({
            block: "secondary" as const,
            choice,
        })),
        { block: "shard", choice: build.runes?.shards.offense, index: 0 },
        { block: "shard", choice: build.runes?.shards.flex, index: 1 },
        { block: "shard", choice: build.runes?.shards.defense, index: 2 },
        { block: "summonerSpells", choice: build.summonerSpells },
        { block: "startingSet", choice: build.startingSet },
        { block: "skillOrder", choice: build.skillOrder },
        { block: "boots", choice: build.boots },
        ...build.items.map((choice, index) => ({
            block: "item" as const,
            choice,
            index,
        })),
    ];
    return all.filter(
        (change): change is BuildChange =>
            change.choice !== undefined && !change.choice.isReference,
    );
}
