/// <reference types="bun" />
import { describe, expect, it, mock } from "bun:test";
import "../test/solidClient";

const { createRoot } = await import("solid-js");

const championData = Object.fromEntries(
    ["1", "2", "3"].map((key) => [key, { name: key }]),
);
mock.module("./DatasetContext", () => ({
    useDataset: () => ({ dataset: () => ({ championData }) }),
}));
mock.module("./DraftViewContext", () => ({
    useDraftView: () => ({
        currentDraftView: () => ({ type: "draft" }),
        setCurrentDraftView: () => {},
    }),
}));
mock.module("./DraftFiltersContext", () => ({
    useDraftFilters: () => ({ resetDraftFilters: () => {} }),
}));
mock.module("../hooks/useMedia", () => ({
    useMedia: () => ({ isDesktop: true, isMobileLayout: () => false }),
}));
(globalThis as any).gtag = () => {};
const { createDraftContext } = await import("./DraftContext");
const draft = () => createRoot(() => createDraftContext());

describe("a champion is in the draft once", () => {
    it("leaves the other team when picked in the same slot", () => {
        const { pickChampion, allyTeam, opponentTeam } = draft();
        pickChampion("ally", 2, "1", undefined);
        pickChampion("opponent", 2, "1", undefined);
        expect(allyTeam[2].championKey).toBeUndefined();
        expect(opponentTeam[2].championKey).toBe("1");
    });

    it("stays when picked again in its own slot", () => {
        const { pickChampion, allyTeam } = draft();
        pickChampion("ally", 2, "1", undefined);
        pickChampion("ally", 2, "1", 3);
        expect(allyTeam[2]).toMatchObject({ championKey: "1", role: 3 });
    });

    it("is not taken from who locked it by someone hovering it", () => {
        const { pickChampion, hoverChampion, allyTeam } = draft();
        pickChampion("ally", 0, "1", undefined);
        hoverChampion("ally", 1, "1", undefined);
        expect(allyTeam[0].championKey).toBe("1");
        expect(allyTeam[1].hoverKey).toBeUndefined();
    });
});

describe("a champion hovered and locked", () => {
    for (const team of ["ally", "opponent"] as const) {
        it(`is no longer hovered once locked by the ${team} team`, () => {
            const { pickChampion, hoverChampion, allyTeam } = draft();
            hoverChampion("ally", 0, "1", 2);
            pickChampion(team, 1, "1", undefined);
            expect(allyTeam[0].hoverKey).toBeUndefined();
            expect(allyTeam[0].role as number).toBe(2);
        });
    }

    it("is counted once when two teammates hover it", () => {
        const { hoverChampion, allyTeam } = draft();
        hoverChampion("ally", 0, "1", undefined);
        hoverChampion("ally", 1, "1", undefined);
        hoverChampion("ally", 0, "1", undefined);
        expect(allyTeam.map((p) => p.hoverKey).slice(0, 2)).toEqual(["1", undefined]);
        hoverChampion("ally", 0, "2", undefined);
        hoverChampion("ally", 1, "1", undefined);
        expect(allyTeam.map((p) => p.hoverKey).slice(0, 2)).toEqual(["2", "1"]);
    });
});

describe("a draft starting over", () => {
    it("leaves your team selected, whoever picks first", () => {
        const { resetAll, pickChampion, selection } = draft();
        pickChampion("opponent", 0, "1", undefined);
        resetAll();
        expect(selection).toMatchObject({ team: "ally", index: 0 });
    });
});
