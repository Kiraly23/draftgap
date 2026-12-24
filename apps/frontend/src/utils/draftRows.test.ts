import { describe, expect, it } from "bun:test";
import type { Suggestion } from "@draftgap/core/src/draft/suggestions";
import { limitRows } from "./draftRows";

const row = (championKey: string, role: number) => ({ championKey, role }) as Suggestion;
const rows = [row("1", 3), row("2", 3), row("3", 3), row("1", 2), row("4", 1)];
const keys = (limits: Parameters<typeof limitRows>[1]) =>
    limitRows(rows, limits).map((s) => `${s.championKey}:${s.role}`);

describe("the picks on offer", () => {
    it("are all there without a limit", () => {
        expect(keys({})).toHaveLength(5);
    });

    it("follow the role, the favourites and both at once", () => {
        const favourite = (key: string, role: number) => key === "1" && role === 3;
        expect(keys({ role: 3 })).toEqual(["1:3", "2:3", "3:3"]);
        expect(keys({ favourite })).toEqual(["1:3"]);
        expect(keys({ role: 1, favourite })).toEqual([]);
    });

    it("keep to a Nuzlocke box, by champion or by role", () => {
        expect(keys({ box: { mode: "hardcore", roles: [], alive: new Set(["1"]) } })).toEqual(["1:3", "1:2"]);
        const box = { mode: "lane", roles: [3 as const], alive: new Set(["1:3", "2:3"]) };
        expect(keys({ box, role: 3 })).toEqual(["1:3", "2:3"]);
        // A role filter outside of the box does not empty it
        expect(keys({ box, role: 1 })).toEqual(["1:3", "2:3"]);
    });
});
