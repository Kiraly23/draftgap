import { describe, expect, it } from "bun:test";
import {
    BotArchetype,
    botArchetype,
    botLanePlan,
    laneEdge,
    supportStyle,
} from "./bot-lane-plan";

const champ = (id: string, tags: string[] = []) => ({
    id,
    attributes: { tags, attackRange: 550 },
});

const ARCHETYPES: BotArchetype[] = [
    "scaler",
    "bully",
    "poke",
    "skirmisher",
    "mage",
];

describe("botArchetype", () => {
    it("reads the archetypes the guides name", () => {
        expect(botArchetype(champ("Jinx"))).toBe("scaler");
        expect(botArchetype(champ("Draven"))).toBe("bully");
        expect(botArchetype(champ("Ezreal", ["Marksman", "Mage"]))).toBe("poke");
        expect(botArchetype(champ("Kaisa"))).toBe("skirmisher");
    });

    it("calls an unlisted mage a mage, and leaves an unlisted marksman unknown", () => {
        expect(botArchetype(champ("Veigar", ["Mage"]))).toBe("mage");
        expect(botArchetype(champ("Sivir", ["Marksman"]))).toBeUndefined();
    });
});

describe("supportStyle", () => {
    it("reads the named supports, then falls back on Riot's tags", () => {
        expect(supportStyle(champ("Leona"))).toBe("engage");
        expect(supportStyle(champ("Lulu"))).toBe("enchanter");
        expect(supportStyle(champ("Lux"))).toBe("poke");
        expect(supportStyle(champ("Galio", ["Tank", "Mage"]))).toBe("engage");
        expect(supportStyle(champ("Zilean", ["Support", "Mage"]))).toBe("poke");
        expect(supportStyle(champ("Bard", ["Support"]))).toBe("enchanter");
        expect(supportStyle(champ("Garen", ["Fighter"]))).toBeUndefined();
    });
});

describe("laneEdge", () => {
    it("follows the guides' grid", () => {
        expect(laneEdge("bully", "scaler")).toBe("ahead");
        expect(laneEdge("scaler", "bully")).toBe("behind");
        expect(laneEdge("poke", "bully")).toBe("ahead");
        expect(laneEdge("scaler", "skirmisher")).toBe("even");
        expect(laneEdge("mage", "poke")).toBe("ahead");
    });

    it("is consistent from both sides of the lane", () => {
        const flip = { ahead: "behind", behind: "ahead", even: "even" };
        for (const a of ARCHETYPES) {
            for (const b of ARCHETYPES) {
                expect(laneEdge(b, a)).toBe(flip[laneEdge(a, b)] as never);
            }
        }
    });

    it("calls a mirror even", () => {
        for (const a of ARCHETYPES) expect(laneEdge(a, a)).toBe("even");
    });
});

describe("botLanePlan", () => {
    it("fills in what is known so far", () => {
        const plan = botLanePlan(champ("Jinx"), undefined, champ("Thresh"));

        expect(plan).toEqual({
            you: "scaler",
            enemy: undefined,
            edge: undefined,
            partner: "engage",
            enemySupport: undefined,
        });
    });

    it("reads the edge once both carries are picked", () => {
        expect(botLanePlan(champ("Jinx"), champ("Lucian")).edge).toBe("behind");
    });
});
