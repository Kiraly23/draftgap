import { RecommendedBuild } from "./recommend";

/** Every rune page the app writes starts with this, and only those it rewrites. */
export const DRAFTGAP_PAGE_NAME = "DraftGap";

const FLASH = 4;

export type RunePagePayload = {
    name: string;
    primaryStyleId: number;
    subStyleId: number;
    selectedPerkIds: number[];
    current: boolean;
};

/**
 * The rune page of a build, in the order the client expects: keystone, the
 * three rows, the two secondary rows, then the offense, flex and defense
 * shards. Nothing when the build misses any of them.
 */
export function runePagePayload(
    build: RecommendedBuild,
    name: string,
): RunePagePayload | undefined {
    const runes = build.runes;
    if (!runes || runes.secondaryPath === undefined) return undefined;
    const { offense, flex, defense } = runes.shards;
    if (
        runes.primary.length !== 3 ||
        runes.secondary.length !== 2 ||
        !offense ||
        !flex ||
        !defense
    ) {
        return undefined;
    }
    return {
        name,
        primaryStyleId: runes.primaryPath,
        subStyleId: runes.secondaryPath,
        selectedPerkIds: [
            runes.keystone,
            ...runes.primary,
            ...runes.secondary,
            offense,
            flex,
            defense,
        ].map((c) => Number(c.id)),
        current: true,
    };
}

export type ClientRunePage = {
    id: number;
    name: string;
    isDeletable: boolean;
    isEditable: boolean;
};

/**
 * Where the page goes: over the app's own page, else in a free slot. The
 * player's own pages are never overwritten: with no room, nothing is written.
 */
export function runePageTarget(
    pages: ClientRunePage[],
    ownedPageCount: number,
):
    | { action: "replace"; id: number }
    | { action: "create" }
    | { action: "full" } {
    const own = pages.find(
        (p) => p.isEditable && p.name.startsWith(DRAFTGAP_PAGE_NAME),
    );
    if (own) return { action: "replace", id: own.id };
    const custom = pages.filter((p) => p.isDeletable).length;
    return custom < ownedPageCount ? { action: "create" } : { action: "full" };
}

/**
 * The two spells, each kept on the key it is already on in champion select;
 * otherwise Flash goes on F (the second spell), as most players have it.
 */
export function spellsPayload(
    setId: string,
    current?: { spell1Id?: number; spell2Id?: number },
) {
    const spells = setId.split("_").map(Number);
    let spell1 = spells.find((s) => s === current?.spell1Id);
    let spell2 = spells.find((s) => s === current?.spell2Id && s !== spell1);
    const rest = spells.filter((s) => s !== spell1 && s !== spell2);
    if (spell2 === undefined) {
        const flash = rest.indexOf(FLASH);
        spell2 =
            flash >= 0 && spell1 === undefined
                ? rest.splice(flash, 1)[0]
                : rest.pop();
    }
    if (spell1 === undefined) spell1 = rest.pop();
    return { spell1Id: spell1!, spell2Id: spell2! };
}

export type ItemSetBlock = {
    type: string;
    items: { id: string; count: number }[];
};

function block(type: string, ids: string[]): ItemSetBlock {
    const counts = new Map<string, number>();
    for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
    return {
        type,
        items: [...counts].map(([id, count]) => ({ id, count })),
    };
}

/** The build's items as a client item set, one per champion. */
export function itemSetPayload(
    build: RecommendedBuild,
    championId: number,
    title: string,
    labels: { start: string; core: string },
) {
    const blocks: ItemSetBlock[] = [];
    if (build.startingSet) {
        blocks.push(block(labels.start, build.startingSet.id.split("_")));
    }
    const core = [
        ...(build.boots ? [build.boots.id] : []),
        ...build.items.map((c) => c.id),
    ];
    if (core.length) blocks.push(block(labels.core, core));

    return {
        uid: `draftgap-${championId}`,
        title,
        type: "custom",
        map: "any",
        mode: "any",
        sortrank: 0,
        startedFrom: "blank",
        associatedChampions: [championId],
        associatedMaps: [11],
        preferredItemSlots: [],
        blocks,
    };
}

/** The player's sets with the app's set for this champion put in, or replaced. */
export function upsertItemSet<T extends { uid?: string }>(sets: T[], set: T) {
    return [...sets.filter((s) => s.uid !== set.uid), set];
}
