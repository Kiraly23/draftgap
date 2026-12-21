import { describe, expect, it } from "bun:test";
import { Role } from "../models/Role";
import { Dataset } from "../models/dataset/Dataset";
import { ChampionData } from "../models/dataset/ChampionData";
import { defaultChampionRoleData } from "../models/dataset/ChampionRoleData";
import { readTeam, traitsOf, winPlan } from "./win-conditions";

/** Champions by Data Dragon id, keyed by the id itself for readability. */
function dataset(ids: string[]): Dataset {
    const championData: Record<string, ChampionData> = {};
    for (const id of ids) {
        const statsByRole = Object.fromEntries(
            [0, 1, 2, 3, 4].map((role) => [role, defaultChampionRoleData()]),
        ) as ChampionData["statsByRole"];
        championData[id] = { id, key: id, name: id, i18n: {}, statsByRole };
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

const team = (
    top: string,
    jungle: string,
    mid: string,
    bot: string,
    sup: string,
) =>
    new Map<Role, string>([
        [Role.Top, top],
        [Role.Jungle, jungle],
        [Role.Middle, mid],
        [Role.Bottom, bot],
        [Role.Support, sup],
    ]);

const styles = (comp: Map<Role, string>) =>
    readTeam(dataset([...comp.values()]), comp).styles.map((s) => s.style);

describe("traitsOf", () => {
    it("knows what a champion does", () => {
        expect(traitsOf("Malphite")).toContain("engage");
        expect(traitsOf("Thresh")).toEqual(
            expect.arrayContaining(["engage", "pick", "peel"]),
        );
    });

    it("leaves a champion it does not know unclassified", () => {
        expect(traitsOf("NotAChampion")).toEqual([]);
    });
});

describe("readTeam", () => {
    it("reads a team of engagers as an engage team", () => {
        const comp = team("Ornn", "Sejuani", "Orianna", "Jinx", "Leona");
        expect(styles(comp)[0]).toBe("engage");
    });

    it("reads a carry with peel around it as protect-the-carry", () => {
        const comp = team("Shen", "Ivern", "Orianna", "Jinx", "Lulu");
        expect(styles(comp)[0]).toBe("protect");
        const read = readTeam(dataset([...comp.values()]), comp);
        expect(read.carries).toEqual(["Jinx"]);
    });

    it("reads long-range mages and marksmen as poke", () => {
        const comp = team("Jayce", "Nidalee", "Xerath", "Ezreal", "Karma");
        expect(styles(comp)[0]).toBe("poke");
    });

    it("counts a splitter only in a side lane", () => {
        const top = team("Fiora", "Amumu", "Orianna", "Jinx", "Leona");
        expect(styles(top)).toContain("split");
        // Darius is a splitter, but not from the bottom lane
        const bot = team("Ornn", "Amumu", "Orianna", "Darius", "Leona");
        expect(styles(bot)).not.toContain("split");
    });

    it("gives at most two identities, the strongest first", () => {
        const comp = team("Camille", "Elise", "Zed", "Ashe", "Blitzcrank");
        const read = readTeam(dataset([...comp.values()]), comp);
        expect(read.styles.length).toBeLessThanOrEqual(2);
        expect(read.styles[0].style).toBe("pick");
        expect(read.styles[0].weight).toBeGreaterThanOrEqual(
            read.styles[1].weight,
        );
    });

    it("gives no identity to champions it does not know", () => {
        const comp = team("A", "B", "C", "D", "E");
        const read = readTeam(dataset([...comp.values()]), comp);
        expect(read.styles).toEqual([]);
        expect(read.known).toBe(0);
    });

    it("needs two of a kind: one engage is a tool, not a plan", () => {
        const comp = team("Garen", "Graves", "Malphite", "Caitlyn", "Soraka");
        expect(styles(comp)).not.toContain("engage");
    });
});

describe("winPlan", () => {
    it("reads both teams and the tempo between them", () => {
        const ally = team("Ornn", "Sejuani", "Orianna", "Jinx", "Leona");
        const enemy = team("Jayce", "Nidalee", "Xerath", "Ezreal", "Karma");
        const data = dataset([...ally.values(), ...enemy.values()]);
        const plan = winPlan(data, data, ally, enemy, {
            ignoreChampionWinrates: false,
            riskLevel: "medium",
            minGames: 0,
        } as never);
        expect(plan.ally.styles[0].style).toBe("engage");
        expect(plan.enemy.styles[0].style).toBe("poke");
        // Champions without any game-length data: no tempo to plan around
        expect(plan.tempo.side).toBe("even");
    });
});
