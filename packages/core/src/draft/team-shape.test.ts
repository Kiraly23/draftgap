import { describe, expect, it } from "bun:test";
import { Dataset } from "../models/dataset/Dataset";
import { ChampionData } from "../models/dataset/ChampionData";
import { defaultChampionRoleData } from "../models/dataset/ChampionRoleData";
import { Role, ROLES } from "../models/Role";
import {
    analyzeTeamShape,
    ChampionAttributes,
    isFrontline,
    isMelee,
} from "./team-shape";

type Spec = {
    key: string;
    magic: number;
    physical: number;
    attributes?: ChampionAttributes;
};

function createDataset(champions: Spec[]): Dataset {
    const championData: Record<string, ChampionData> = {};

    for (const spec of champions) {
        const statsByRole = {} as ChampionData["statsByRole"];
        for (const role of ROLES) {
            const roleData = defaultChampionRoleData();
            roleData.games = 10000;
            roleData.wins = 5000;
            roleData.damageProfile = {
                magic: spec.magic,
                physical: spec.physical,
                true: 0,
            };
            statsByRole[role] = roleData;
        }

        championData[spec.key] = {
            id: spec.key,
            key: spec.key,
            name: spec.key,
            i18n: {},
            statsByRole,
            attributes: spec.attributes,
        };
    }

    return {
        version: "test",
        date: new Date(0).toISOString(),
        championData,
        itemData: {},
        runeData: {},
        runePathData: {},
        statShardData: {},
        summonerSpellData: {},
    };
}

const tank: ChampionAttributes = { tags: ["Tank"], attackRange: 125 };
const meleeFighter: ChampionAttributes = {
    tags: ["Fighter"],
    attackRange: 175,
};
const rangedFighter: ChampionAttributes = {
    tags: ["Fighter"],
    attackRange: 525,
};
const marksman: ChampionAttributes = { tags: ["Marksman"], attackRange: 550 };
const mage: ChampionAttributes = { tags: ["Mage"], attackRange: 550 };

const fullTeam = (keys: string[]) =>
    new Map<Role, string>(keys.map((k, i) => [i as Role, k]));

describe("champion attributes", () => {
    it("separates melee from ranged on attack range", () => {
        expect(isMelee(tank)).toBe(true);
        expect(isMelee(meleeFighter)).toBe(true);
        expect(isMelee(marksman)).toBe(false);
    });

    it("counts tanks and melee fighters as frontline, ranged fighters not", () => {
        expect(isFrontline(tank)).toBe(true);
        expect(isFrontline(meleeFighter)).toBe(true);
        // A ranged fighter holds no ground
        expect(isFrontline(rangedFighter)).toBe(false);
        expect(isFrontline(marksman)).toBe(false);
    });
});

describe("analyzeTeamShape", () => {
    it("says nothing about a balanced team", () => {
        const dataset = createDataset([
            { key: "a", magic: 100, physical: 0, attributes: tank },
            { key: "b", magic: 100, physical: 0, attributes: mage },
            { key: "c", magic: 0, physical: 100, attributes: marksman },
            { key: "d", magic: 0, physical: 100, attributes: meleeFighter },
            { key: "e", magic: 50, physical: 50, attributes: mage },
        ]);
        const shape = analyzeTeamShape(
            dataset,
            fullTeam(["a", "b", "c", "d", "e"]),
        );

        expect(shape.damage.dominantShare).toBeCloseTo(0.5, 6);
        expect(shape.findings).toHaveLength(0);
    });

    it("flags a team whose damage is nearly all one type", () => {
        const dataset = createDataset([
            { key: "a", magic: 0, physical: 100, attributes: tank },
            { key: "b", magic: 0, physical: 100, attributes: marksman },
            { key: "c", magic: 0, physical: 100, attributes: meleeFighter },
            { key: "d", magic: 0, physical: 100, attributes: meleeFighter },
            { key: "e", magic: 10, physical: 90, attributes: mage },
        ]);
        const shape = analyzeTeamShape(
            dataset,
            fullTeam(["a", "b", "c", "d", "e"]),
        );
        const finding = shape.findings.find((f) => f.id === "damage-imbalance");

        expect(finding).toBeDefined();
        expect(finding!.severity).toBe("warning");
        expect(shape.damage.dominantType).toBe("physical");
    });

    it("flags a team with nobody able to hold ground", () => {
        const dataset = createDataset([
            { key: "a", magic: 50, physical: 50, attributes: marksman },
            { key: "b", magic: 50, physical: 50, attributes: mage },
            { key: "c", magic: 50, physical: 50, attributes: mage },
            { key: "d", magic: 50, physical: 50, attributes: rangedFighter },
            { key: "e", magic: 50, physical: 50, attributes: marksman },
        ]);
        const shape = analyzeTeamShape(
            dataset,
            fullTeam(["a", "b", "c", "d", "e"]),
        );

        expect(shape.frontlineCount).toBe(0);
        expect(shape.findings.some((f) => f.id === "no-frontline")).toBe(true);
    });

    it("stays quiet on an incomplete draft", () => {
        const dataset = createDataset([
            { key: "a", magic: 0, physical: 100, attributes: marksman },
            { key: "b", magic: 0, physical: 100, attributes: marksman },
        ]);
        const shape = analyzeTeamShape(
            dataset,
            new Map<Role, string>([
                [0, "a"],
                [1, "b"],
            ]),
        );
        // Two picks say nothing about the final shape
        expect(shape.findings).toHaveLength(0);
    });

    it("still reads damage on a dataset without champion attributes", () => {
        const dataset = createDataset([
            { key: "a", magic: 0, physical: 100 },
            { key: "b", magic: 0, physical: 100 },
            { key: "c", magic: 0, physical: 100 },
            { key: "d", magic: 0, physical: 100 },
            { key: "e", magic: 0, physical: 100 },
        ]);
        const shape = analyzeTeamShape(
            dataset,
            fullTeam(["a", "b", "c", "d", "e"]),
        );

        expect(shape.frontlineCount).toBeUndefined();
        expect(shape.findings.some((f) => f.id === "damage-imbalance")).toBe(
            true,
        );
        // Cannot claim anything about frontline without attributes
        expect(shape.findings.some((f) => f.id === "no-frontline")).toBe(false);
    });

    it("flags an entirely melee team", () => {
        const dataset = createDataset([
            { key: "a", magic: 50, physical: 50, attributes: tank },
            { key: "b", magic: 50, physical: 50, attributes: meleeFighter },
            { key: "c", magic: 50, physical: 50, attributes: meleeFighter },
            { key: "d", magic: 50, physical: 50, attributes: tank },
            { key: "e", magic: 50, physical: 50, attributes: meleeFighter },
        ]);
        const shape = analyzeTeamShape(
            dataset,
            fullTeam(["a", "b", "c", "d", "e"]),
        );

        expect(shape.meleeCount).toBe(5);
        expect(shape.findings.some((f) => f.id === "all-melee")).toBe(true);
    });
});
