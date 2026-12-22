/// <reference types="bun" />
import { describe, expect, it, mock } from "bun:test";

// Bun resolves solid-js to its server build, where nothing is reactive
// @ts-ignore -- the browser build has no types of its own
mock.module("solid-js", () => import("solid-js/dist/solid.js"));
const { createRoot, createSignal } = await import("solid-js");
const { createComparison } = await import("./createComparison");

function setup() {
    return createRoot((dispose) => {
        const [index, setIndex] = createSignal(1);
        const [duo, setDuo] = createSignal({ name: "A", myRole: 3 });
        const [search, setSearch] = createSignal("");
        const comparison = createComparison({
            slot: () => ["ally", index(), undefined, duo().myRole],
            search,
            expressMode: () => true,
        });
        return { ...comparison, setIndex, setDuo, setSearch, dispose };
    });
}

describe("createComparison", () => {
    it("keeps the pair when the duo is updated without a role change", () => {
        const c = setup();
        c.setCompared(["19", "17"]);
        c.setDuo({ name: "B", myRole: 3 });
        expect(c.compared()).toEqual(["19", "17"]);
        expect(c.visibleMode()).toBe("compare");
        c.dispose();
    });

    it("closes on a real change of role or slot", () => {
        const c = setup();
        c.setCompared(["19", "17"]);
        c.setDuo({ name: "A", myRole: 2 });
        expect(c.compared()).toBeUndefined();
        expect(c.visibleMode()).toBe("express");
        c.setCompared(["19", "17"]);
        c.setIndex(2);
        expect(c.compared()).toBeUndefined();
        c.dispose();
    });

    it("shows the table during a search, then the same pair again", () => {
        const c = setup();
        c.setCompared(["19", "17"]);
        c.setSearch("zz");
        expect(c.visibleMode()).toBe("table");
        c.setDuo({ name: "B", myRole: 3 });
        c.setSearch("");
        expect(c.visibleMode()).toBe("compare");
        expect(c.compared()).toEqual(["19", "17"]);
        c.setSearch("zz");
        c.setDuo({ name: "B", myRole: 2 });
        c.setSearch("");
        expect(c.visibleMode()).toBe("express");
        c.dispose();
    });
});
