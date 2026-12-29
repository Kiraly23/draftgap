import { expect, test } from "bun:test";
import { leftover } from "./budget";
import { loadPatch } from "./data";
import { compatible } from "./items";
import {
    balanced,
    candidates,
    compare,
    equip,
    family,
    pressure,
    validate,
} from "./radar";
import { BOOTS } from "./search";
import { SITUATIONS } from "./situations";
import { STUDY } from "./study";

const patch = await loadPatch("16.24");

test("le nombre de durées ne donne pas plus de poids à une famille", () => {
    const [short, long, other] = SITUATIONS;
    expect(balanced([4, 1], [short, other])).toBeCloseTo(2);
    expect(balanced([4, 4, 1], [short, long, other])).toBeCloseTo(2);
    expect(new Set(SITUATIONS.map((s) => family(s.name))).size).toBe(8);
    expect(() => balanced([], [])).toThrow();
    expect(() => balanced([0], [short])).toThrow();
    expect(() => balanced([1, 2], [short])).toThrow();
});

test("trios distincts, réalisables avec bottes et départ, y compris les références", () => {
    for (const [key, { popular }] of Object.entries(STUDY)) {
        const trios = candidates(patch, key);
        const keys = new Set(trios.map((ids) => [...ids].sort().join("/")));
        expect(keys.size).toBe(trios.length);
        expect(keys.has([...popular].sort().join("/"))).toBe(true);
        expect(
            trios.every(
                (ids) =>
                    ids.length === 3 &&
                    new Set(ids).size === 3 &&
                    compatible(ids.map((id) => patch.items[id])) &&
                    BOOTS.some((boot) => leftover(patch, ids, boot) >= 0),
            ),
        ).toBe(true);
    }
});

test("un parcours identique donne les mêmes tirages et un écart nul", () => {
    const { final, order } = equip(patch, "ezreal", STUDY.ezreal.popular);
    expect([...order].sort()).toEqual([...final.items, final.boots].sort());
    expect(final.left).toBeGreaterThanOrEqual(0);
    const a = validate(patch, "ezreal", final, 12);
    const b = validate(patch, "ezreal", final, 12);
    expect(a).toEqual(b);
    expect(a.every((x) => Number.isFinite(x.dps) && x.dps > 0)).toBe(true);
    expect(compare(a, b)).toMatchObject({
        overall: 1,
        ahead: 0,
        behind: 0,
        survival: 0,
    });
    const check = pressure(patch, "ezreal", final, 12);
    expect(check).toHaveLength(2);
    for (const s of check) {
        const index = SITUATIONS.findIndex((scene) => scene.name === s.name);
        expect(s.survival[1]).toBe(a[index].survival);
        expect(s.survival.every((p) => p >= 0 && p <= 1)).toBe(true);
    }
});

test("les limites incluses à deux pour cent restent à égalité et la survie est séparée", () => {
    const a = SITUATIONS.map(() => ({ dps: 100, survival: 1 }));
    const b = structuredClone(a);
    a[0].dps = 102;
    a[1].dps = 98;
    a[2] = { dps: 109, survival: 0.25 };
    a[3].dps = 94;
    expect(compare(a, b)).toMatchObject({
        best: 2,
        worst: 3,
        ahead: 1,
        behind: 1,
        survival: -0.75,
    });
});
