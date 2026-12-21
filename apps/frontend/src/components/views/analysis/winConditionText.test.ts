/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type {
    Style,
    TeamRead,
    WinPlan,
} from "@draftgap/core/src/draft/win-conditions";
import type { Tempo } from "@draftgap/core/src/draft/game-plan";
import {
    MAX_CONDITIONS,
    ourConditions,
    theirConditions,
} from "./winConditionText";

const name = (key: string) => key;

function team(styles: Style[], carries: string[] = []): TeamRead {
    return {
        styles: styles.map((style) => ({
            style,
            champions: ["A", "B"],
            weight: 2,
        })),
        carries,
        pickers: [],
        engagers: [],
        known: 5,
    };
}

function plan(
    ally: TeamRead,
    enemy: TeamRead,
    side: Tempo["side"] = "even",
): WinPlan {
    return {
        ally,
        enemy,
        tempo: { gaps: [], shift: 0, side, strong: false } as Tempo,
        turn: "25-30",
    };
}

describe("ourConditions", () => {
    test("keeps the measured tempo right after the strongest identity", () => {
        const out = ourConditions(
            plan(team(["engage", "poke"]), team([]), "early"),
            name,
        );
        expect(out).toHaveLength(MAX_CONDITIONS);
        expect(out[0].title).toBe("Forcer les combats à 5");
        expect(out[1].title).toBe("Gagner avant que la partie tourne");
        expect(out[2].title).toBe("User avant d'engager");
    });

    test("never shows more than three conditions", () => {
        const out = ourConditions(
            plan(team(["engage", "poke", "dive"]), team([]), "late"),
            name,
        );
        expect(out.length).toBeLessThanOrEqual(MAX_CONDITIONS);
        expect(out.map((c) => c.title)).toContain("Tenir jusqu'à votre moment");
    });

    test("tempo alone replaces the generic fallback", () => {
        const out = ourConditions(plan(team([]), team([]), "late"), name);
        expect(out.map((c) => c.title)).toEqual(["Tenir jusqu'à votre moment"]);
    });

    test("no identity and no tempo gives one generic line", () => {
        const out = ourConditions(plan(team([]), team([])), name);
        expect(out.map((c) => c.title)).toEqual([
            "Jouer les lanes et les timings",
        ]);
    });
});

describe("theirConditions", () => {
    test("their early tempo is our late side", () => {
        const out = theirConditions(
            plan(team([]), team(["pick"]), "late"),
            name,
        );
        expect(out.map((c) => c.title)).toEqual([
            "Ils cherchent un joueur isolé (A et B)",
            "Ils doivent gagner tôt",
        ]);
    });

    test("an even game with no enemy identity says so once", () => {
        const out = theirConditions(plan(team([]), team([])), name);
        expect(out.map((c) => c.title)).toEqual(["Pas de plan marqué"]);
    });

    test("a protected carry never contradicts their measured early tempo", () => {
        const out = theirConditions(
            plan(team([]), team(["protect"], ["Jax", "Kai'Sa"]), "late"),
            name,
        );
        const protect = out.find((c) => c.title.startsWith("Ils jouent autour"))!;
        expect(protect.detail).toContain("attrapez-les");
        expect(protect.detail).not.toContain("partie longue");
    });
});
