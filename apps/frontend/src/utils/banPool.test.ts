import { describe, expect, test } from "bun:test";
import { Role } from "@draftgap/core/src/models/Role";
import { banPool, keptFromBans } from "./banPool";

const base = {
    role: Role.Bottom,
    chosen: ["a", "b"],
    seen: [
        { championKey: "a", role: Role.Bottom },
        { championKey: "top", role: Role.Top },
        { championKey: "gone", role: Role.Bottom },
        { championKey: "unsure" },
    ],
    known: (key: string) => key !== "gone",
};

describe("champions protégés des bans", () => {
    test("le pool choisi compte même sans partie, focus ni favori", () => {
        expect(banPool({ ...base, seen: [] }).map((p) => p.championKey)).toEqual(
            ["a", "b"],
        );
        expect(banPool(base)).toEqual([
            { championKey: "a", role: Role.Bottom, weight: 2 },
            { championKey: "b", role: Role.Bottom, weight: 1 },
        ]);
    });
    test("il reste protégé une fois un autre pick annoncé", () => {
        const stated = { championKey: "c", role: Role.Bottom, weight: 1 };
        const pool = banPool({ ...base, stated });
        expect(pool).toEqual([stated]);
        expect([
            ...keptFromBans({
                pools: [pool, []],
                chosen: base.chosen,
                wanted: ["d", undefined],
            }),
        ]).toEqual(["c", "a", "b", "d"]);
    });
});
