import { describe, expect, test } from "bun:test";
import { atLevel, loadPatch } from "./data";
import { compile, hashName } from "./formulas";
import { MODELLED, OMITTED, offensiveItems } from "./items";
import { CONDITIONS, targets, type Runes } from "./scenarios";
import { best, prepare, simulate } from "./simulate";
import expected from "../verification/expected.json";

const patch = await loadPatch("16.24");
const runes: Runes = { keystone: "tempo", slot: "fin" };
const IDS: Record<string, string> = {
    kraken: "6672",
    guinsoo: "3124",
    terminus: "3302",
    botrk: "3153",
    nashor: "3115",
    ie: "3031",
    pd: "3046",
    wits: "3091",
    rabadon: "3089",
    dusk: "2510",
    void: "3135",
};
const build = (champion: string, items: string[], level = 13, boots = "3006") =>
    prepare({ patch, champion, level, items, boots, runes });

describe("formules lues dans les fichiers du jeu", () => {
    test("redonnent les valeurs calculées à la main", () => {
        // Kraken au niveau 18 : (150 + 5 × 10) × 0,8 à distance.
        expect(compile(patch.items["6672"], "DamageAmount", 18)[0]).toBeCloseTo(
            160,
        );
        // Passif de Kai'Sa : 4 à 30 selon le niveau, +12 % d'AP.
        const passive = compile(
            patch.champions.kaisa.spells.KaisaPassive,
            "PBaseDamage",
            18,
        );
        expect(passive[0]).toBeCloseTo(30);
        expect(passive[4]).toBeCloseTo(0.12);
        expect(hashName("RangeModifier")).toBe("{a99340ef}");
        // Kai'Sa niveau 18 : 59 + 2,6 × 17.
        expect(atLevel(patch.champions.kaisa.ad, 18)).toBeCloseTo(103.2, 1);
    });
    test("refusent une formule inconnue plutôt que de rendre zéro", () => {
        expect(() =>
            compile(
                {
                    values: {},
                    calcs: { x: { mFormulaParts: [{ __type: "?" }] } },
                },
                "x",
                1,
            ),
        ).toThrow();
    });
});

describe("simulateur", () => {
    for (const [i, e] of expected.entries())
        test(`rejoint le calcul indépendant n° ${i + 1} (${e.champion})`, () => {
            const items = e.items.flatMap((x) => IDS[x] ?? []);
            const boots = e.items.includes("sorc") ? "3020" : "3006";
            const r = simulate(
                build(e.champion, items, e.level, boots),
                { name: "", hp: e.hp, bonusHp: 0, armor: e.armor, mr: e.mr },
                CONDITIONS[0],
                e.rotation,
            );
            expect(r.attacks).toBe(e.attacks);
            expect(r.killed).toBe(e.kill !== null);
            if (e.kill !== null)
                expect(Math.abs(r.kill - e.kill)).toBeLessThan(0.03);
            else expect(r.damage[2] / e.dealt).toBeCloseTo(1, 2);
        });
    test("un nerf plus petit qu'une attaque reste visible", async () => {
        const before = await loadPatch("16.23");
        const time = (p: typeof patch) =>
            best(
                prepare({
                    patch: p,
                    champion: "kaisa",
                    level: 13,
                    items: ["6672", "3124", "3302"],
                    boots: "3006",
                    runes,
                }),
                targets(13, 3)[1],
                CONDITIONS[1],
            ).pace;
        // Le Q de Kai'Sa perd 5 dégâts de base en 16.24, environ 1 % ici.
        expect(time(patch) / time(before)).toBeGreaterThan(1.001);
        expect(time(patch) / time(before)).toBeLessThan(1.03);
    });
    test("le temps lissé reste entre l'avant-dernier et le dernier coup", () => {
        const b = build("kogmaw", ["3124", "6675", "3302"]);
        for (const t of targets(13, 3))
            for (const c of CONDITIONS) {
                const r = simulate(b, t, c, "W");
                expect(r.pace).toBeLessThanOrEqual(r.kill + 1e-9);
                expect(r.pace).toBeGreaterThan(r.kill - 1.5);
            }
    });
    test("les seuils d'évolution de Kai'Sa suivent les objets et le niveau", () => {
        const evolved = (items: string[], level: number) =>
            build("kaisa", items, level).evolved;
        expect(evolved(["6672"], 9).Q).toBe(false);
        expect(evolved(["6672", "3031"], 11).Q).toBe(true);
        expect(evolved(["3115"], 9).W).toBe(false);
        expect(evolved(["3115", "3124"], 11).W).toBe(true);
    });
    test("jouer dans de moins bonnes conditions ne tue jamais plus vite", () => {
        for (const champion of ["kaisa", "kogmaw"])
            for (const items of [
                ["6672", "3124", "3302"],
                ["3031", "3036", "3046"],
                ["3115", "3089", "3135"],
            ])
                for (const target of targets(13, 3)) {
                    const times = CONDITIONS.map(
                        (c) => best(build(champion, items), target, c).pace,
                    );
                    expect(times[1]).toBeGreaterThanOrEqual(times[0]);
                    expect(times[2]).toBeGreaterThanOrEqual(times[1]);
                }
    });
    test("chaque objet offensif est calculé, déclaré incomplet ou sans effet de dégâts", () => {
        const neutral = [
            "2065",
            "2517",
            "3026",
            "3033",
            "3046",
            "3053",
            "3072",
            "3102",
            "3107",
            "3116",
            "3135",
            "3137",
            "3139",
            "3142",
            "3156",
            "3157",
            "3165",
            "3814",
            "4628",
            "4629",
            "6333",
            "6609",
            "6617",
            "6673",
            "6694",
            "6695",
            "6696",
        ];
        const unknown = offensiveItems(patch).filter(
            (id) =>
                !(id in MODELLED) && !(id in OMITTED) && !neutral.includes(id),
        );
        expect(unknown).toEqual([]);
    });
});
