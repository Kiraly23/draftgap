import { describe, expect, it } from "bun:test";
import { PartialBuildDataset } from "../models/build/BuildDataset";
import { RuneData } from "../models/dataset/RuneData";
import { BuildComparison, ChoiceComparison } from "./compare";
import { buildChanges, pickChoice, recommendBuild } from "./recommend";

const ref: ChoiceComparison = {
    delta: 0,
    stdError: 0,
    isReference: true,
    tied: false,
};
const alt = (delta: number, tied = false): ChoiceComparison => ({
    delta,
    stdError: 0.01,
    isReference: false,
    tied,
});
const games = (n: number) => ({ wins: n / 2, games: n });

describe("pickChoice", () => {
    it("keeps references when tied", () => {
        const choice = pickChoice(
            { a: ref, b: alt(0.4, true) },
            { a: games(800), b: games(200) },
        );
        expect(choice).toEqual({
            id: "a",
            delta: 0,
            isReference: true,
            referenceId: "a",
        });
    });

    it("takes the best lead beyond the noise", () => {
        const choice = pickChoice(
            { a: ref, b: alt(0.1), c: alt(0.3), d: alt(-0.5) },
            { a: games(600), b: games(200), c: games(100), d: games(100) },
        );
        expect(choice).toEqual({
            id: "c",
            delta: 0.3,
            isReference: false,
            referenceId: "a",
        });
    });

    it("ignores choices under 1%", () => {
        const choice = pickChoice(
            { a: ref, b: alt(0.5) },
            { a: games(995), b: games(5) },
        );
        expect(choice?.id).toBe("a");
    });

    it("never repeats an item", () => {
        const comparisons = { a: ref, b: alt(0.3), c: alt(0.2) };
        const stats = { a: games(600), b: games(200), c: games(200) };
        expect(pickChoice(comparisons, stats, new Set(["b"]))?.id).toBe("c");
        // The reference itself taken: the best of the rest, or nothing
        expect(pickChoice(comparisons, stats, new Set(["a", "b"]))).toEqual({
            id: "c",
            delta: 0,
            isReference: true,
            referenceId: "c",
        });
        expect(
            pickChoice({ a: ref }, { a: games(10) }, new Set(["a"])),
        ).toBeUndefined();
    });

    it("reads a slot whose reference is bought against what is left", () => {
        // a, the most played, is already bought: no gain is measured against it
        const choice = pickChoice(
            { a: ref, b: alt(-0.2), c: alt(0.4) },
            { a: games(600), b: games(300), c: games(100) },
            new Set(["a"]),
        );
        expect(choice).toEqual({
            id: "b",
            delta: 0,
            isReference: true,
            referenceId: "b",
        });
    });

    it("omits empty blocks", () => {
        expect(pickChoice({}, {})).toBeUndefined();
    });
});

const rune = (id: number, pathId: number, slot: number): RuneData => ({
    id,
    key: String(id),
    name: String(id),
    icon: "",
    pathId,
    slot,
    index: 0,
});

// Path 8000: keystones 1, 2; rows 11/12, 21/22, 31/32
// Path 8100: keystone 3; rows 41, 51, 61
const runeData: Record<number, RuneData> = Object.fromEntries(
    [
        rune(1, 8000, 0),
        rune(2, 8000, 0),
        rune(11, 8000, 1),
        rune(12, 8000, 1),
        rune(21, 8000, 2),
        rune(22, 8000, 2),
        rune(31, 8000, 3),
        rune(32, 8000, 3),
        rune(3, 8100, 0),
        rune(41, 8100, 1),
        rune(51, 8100, 2),
        rune(61, 8100, 3),
    ].map((r) => [r.id, r]),
);

const emptyComparison = (): BuildComparison => ({
    items: { boots: {}, startingSets: {}, statsByOrder: [] },
    summonerSpells: {},
    skills: {
        order: {} as BuildComparison["skills"]["order"],
        levels: [],
    },
    runes: {
        primary: {},
        secondary: {},
        shards: { offense: {}, defense: {}, flex: {} },
    },
});

const emptyStats = (): PartialBuildDataset =>
    ({
        championKey: "222",
        role: 3,
        wins: 0,
        games: 0,
        runes: {
            primary: {},
            secondary: {},
            shards: { offense: {}, defense: {}, flex: {} },
        },
        items: { boots: {}, statsByOrder: [], startingSets: {}, sets: {} },
        summonerSpells: {},
        skills: { order: {}, level: [] },
    }) as unknown as PartialBuildDataset;

describe("recommendBuild", () => {
    it("omits empty blocks", () => {
        const build = recommendBuild(runeData, emptyStats(), emptyComparison());
        expect(build.runes).toBeUndefined();
        expect(build.items).toEqual([]);
        expect(build.boots).toBeUndefined();
        expect(buildChanges(build)).toEqual([]);
    });

    it("builds runes from the keystone's path", () => {
        const stats = emptyStats();
        const comparison = emptyComparison();
        stats.runes.primary = {
            1: games(700),
            2: games(300),
            11: games(600),
            12: games(400),
            21: games(500),
            22: games(500),
            31: games(900),
            32: games(100),
            41: games(20),
        };
        comparison.runes.primary = {
            1: ref,
            2: alt(0.2),
            11: ref,
            12: alt(0.1, true),
            21: ref,
            22: alt(-0.1),
            31: ref,
            32: alt(-0.2),
            41: ref,
        };
        // Path 8100 is the most played secondary; row 51 never played
        stats.runes.secondary = {
            41: games(80),
            51: games(0),
            61: games(50),
            12: games(30),
        };
        comparison.runes.secondary = { 41: ref, 61: ref, 12: ref };

        const build = recommendBuild(runeData, stats, comparison);

        expect(build.runes?.primaryPath).toBe(8000);
        expect(build.runes?.keystone.id).toBe("2");
        expect(build.runes?.primary.map((c) => c.id)).toEqual([
            "11",
            "21",
            "31",
        ]);
        // secondary keeps two played rows, in row order
        expect(build.runes?.secondaryPath).toBe(8100);
        expect(build.runes?.secondary.map((c) => c.id)).toEqual(["41", "61"]);
    });

    it("numbers the items and shard rows it changes", () => {
        const stats = emptyStats();
        const comparison = emptyComparison();
        stats.items.statsByOrder = [
            { 100: games(600) },
            { 200: games(600), 300: games(400) },
        ];
        comparison.items.statsByOrder = [
            { 100: ref },
            { 200: ref, 300: alt(0.2) },
        ];
        stats.runes.shards.defense = { 1: games(600), 2: games(400) };
        comparison.runes.shards.defense = { 1: ref, 2: alt(0.1) };
        stats.runes.primary = { 1: games(10) };
        comparison.runes.primary = { 1: ref };

        const changes = buildChanges(
            recommendBuild(runeData, stats, comparison),
        );

        expect(changes.map((c) => [c.block, c.index, c.choice.id])).toEqual([
            ["shard", 2, "2"],
            ["item", 1, "300"],
        ]);
    });

    it("never repeats an item, boots included", () => {
        const stats = emptyStats();
        const comparison = emptyComparison();
        stats.items.boots = { 9: games(900) };
        comparison.items.boots = { 9: ref };
        stats.items.statsByOrder = [
            { 100: games(600), 200: games(400) },
            { 200: games(500), 100: games(300), 9: games(200) },
            { 200: games(700), 300: games(300) },
        ];
        comparison.items.statsByOrder = [
            { 100: ref, 200: alt(-0.1) },
            { 200: ref, 100: alt(0.5), 9: alt(0.9) },
            { 200: ref, 300: alt(-0.3) },
        ];

        const build = recommendBuild(runeData, stats, comparison);

        expect(build.boots?.id).toBe("9");
        expect(build.items.map((c) => c.id)).toEqual(["100", "200", "300"]);
        // 300 stands in for an item already bought: not a change
        expect(build.items[2].isReference).toBe(true);
        expect(buildChanges(build)).toEqual([]);
    });

    it("lists only the choices that differ from the most played", () => {
        const stats = emptyStats();
        const comparison = emptyComparison();
        stats.summonerSpells = { "4_7": games(800), "4_21": games(200) };
        comparison.summonerSpells = { "4_7": ref, "4_21": alt(0.4) };
        stats.items.boots = { 9: games(900) };
        comparison.items.boots = { 9: ref };

        const changes = buildChanges(
            recommendBuild(runeData, stats, comparison),
        );

        expect(changes).toEqual([
            {
                block: "summonerSpells",
                choice: {
                    id: "4_21",
                    delta: 0.4,
                    isReference: false,
                    referenceId: "4_7",
                },
            },
        ]);
    });
});
