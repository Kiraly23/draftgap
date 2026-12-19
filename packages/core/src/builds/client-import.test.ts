import { describe, expect, it } from "bun:test";
import { RecommendedBuild, RecommendedChoice } from "./recommend";
import {
    DRAFTGAP_PAGE_NAME,
    itemSetPayload,
    runePagePayload,
    runePageTarget,
    spellsPayload,
    upsertItemSet,
} from "./client-import";

const c = (id: string): RecommendedChoice => ({
    id,
    delta: 0,
    isReference: true,
    referenceId: id,
});

const build: RecommendedBuild = {
    runes: {
        primaryPath: 8000,
        keystone: c("8008"),
        primary: [c("9111"), c("9104"), c("8014")],
        secondaryPath: 8100,
        secondary: [c("8139"), c("8135")],
        shards: { offense: c("5005"), flex: c("5008"), defense: c("5011") },
    },
    summonerSpells: c("7_4"),
    startingSet: c("1055_2003"),
    skillOrder: c("QWE"),
    boots: c("3006"),
    items: [c("3031"), c("3094"), c("3036")],
};

describe("runePagePayload", () => {
    it("lists keystone, rows, secondary rows, then offense, flex, defense", () => {
        expect(runePagePayload(build, "DraftGap Jinx")).toEqual({
            name: "DraftGap Jinx",
            primaryStyleId: 8000,
            subStyleId: 8100,
            selectedPerkIds: [
                8008, 9111, 9104, 8014, 8139, 8135, 5005, 5008, 5011,
            ],
            current: true,
        });
    });

    it("gives nothing for an incomplete page", () => {
        const partial = {
            ...build,
            runes: { ...build.runes!, secondary: [c("8139")] },
        };
        expect(runePagePayload(partial, "x")).toBeUndefined();
        expect(runePagePayload({ items: [] }, "x")).toBeUndefined();
    });
});

describe("runePageTarget", () => {
    const page = (id: number, name: string, isDeletable = true) => ({
        id,
        name,
        isDeletable,
        isEditable: isDeletable,
    });

    it("rewrites the app's own page", () => {
        expect(
            runePageTarget(
                [page(1, "Mine"), page(2, `${DRAFTGAP_PAGE_NAME} Jinx`)],
                2,
            ),
        ).toEqual({ action: "replace", id: 2 });
    });

    it("creates one while there is room", () => {
        expect(
            runePageTarget([page(1, "Mine"), page(9, "Pre", false)], 2),
        ).toEqual({ action: "create" });
    });

    it("never touches the player's pages when full", () => {
        expect(runePageTarget([page(1, "A"), page(2, "B")], 2)).toEqual({
            action: "full",
        });
    });
});

describe("spellsPayload", () => {
    it("keeps each spell on the key it is already on", () => {
        // Flash on F (spell 2) stays there
        expect(spellsPayload("4_7", { spell1Id: 14, spell2Id: 4 })).toEqual({
            spell1Id: 7,
            spell2Id: 4,
        });
    });

    it("puts Flash on F by default", () => {
        expect(spellsPayload("7_4")).toEqual({ spell1Id: 7, spell2Id: 4 });
    });
});

describe("item sets", () => {
    it("builds one block per stage, counting duplicates", () => {
        const set = itemSetPayload(build, 222, "DraftGap Jinx", {
            start: "Départ",
            core: "Objets",
        });
        expect(set.associatedChampions).toEqual([222]);
        expect(set.uid).toBe("draftgap-222");
        expect(set.blocks).toEqual([
            {
                type: "Départ",
                items: [
                    { id: "1055", count: 1 },
                    { id: "2003", count: 1 },
                ],
            },
            {
                type: "Objets",
                items: ["3006", "3031", "3094", "3036"].map((id) => ({
                    id,
                    count: 1,
                })),
            },
        ]);
        const potions = itemSetPayload(
            { ...build, startingSet: c("1055_2003_2003") },
            222,
            "t",
            { start: "Départ", core: "Objets" },
        );
        expect(potions.blocks[0].items).toEqual([
            { id: "1055", count: 1 },
            { id: "2003", count: 2 },
        ]);
    });

    it("replaces its own set and keeps the player's", () => {
        const mine = { uid: "mine", title: "Mine" };
        const old = { uid: "draftgap-222", title: "old" };
        const fresh = itemSetPayload(build, 222, "new", {
            start: "a",
            core: "b",
        });
        expect(upsertItemSet([mine, old], fresh)).toEqual([mine, fresh]);
        expect(upsertItemSet([mine], fresh)).toEqual([mine, fresh]);
    });
});
