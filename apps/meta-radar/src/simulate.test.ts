import { describe, expect, test } from "bun:test";
import { atLevel, loadPatch } from "./data";
import { compile, hashName } from "./formulas";
import { MODELLED, OMITTED, offensiveItems } from "./items";
import { INDICATORS, pareto, type Indicators } from "./indicators";
import { fights, scenes, seeded } from "./montecarlo";
import { curve, thresholds } from "./progress";
import { CONDITIONS, STAGES, targets, type Runes } from "./scenarios";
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
    bow: "1086",
    yuntal: "3032",
    dominik: "3036",
    collector: "6676",
    crypt: "3137",
    shadow: "4645",
    navori: "6675",
    trinity: "3078",
    hexo: "2523",
    axiom: "6696",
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
    // Le second simulateur est écrit en Python, avec des pas de 1 ms.
    for (const [i, e] of expected.entries())
        test(`rejoint le calcul indépendant n° ${i + 1} (${e.champ})`, () => {
            const c = e as typeof e & {
                rune?: Runes["keystone"];
                slot?: Runes["slot"];
                bonus_hp?: number;
                uptime?: number;
                acc?: number;
                iso?: number;
            };
            const r = simulate(
                prepare({
                    patch,
                    champion: e.champ,
                    level: e.level,
                    items: e.items.flatMap((x) => IDS[x] ?? []),
                    boots: e.items.includes("sorc") ? "3020" : "3006",
                    runes: {
                        keystone: c.rune ?? "tempo",
                        slot: c.slot ?? "fin",
                    },
                }),
                {
                    name: "",
                    hp: e.hp0,
                    bonusHp: c.bonus_hp ?? 0,
                    armor: e.armor,
                    mr: e.mr,
                },
                {
                    ...CONDITIONS[0],
                    uptime: c.uptime ?? 1,
                    accuracy: c.acc ?? 1,
                    isolation: c.iso ?? 1,
                },
                e.spells,
            );
            expect(r.killed).toBe(e.kill !== null);
            expect(r.attacks).toBe(e.attacks);
            if (e.kill !== null)
                expect(Math.abs(r.kill - e.kill)).toBeLessThan(0.03);
            else expect(r.damage[2] / e.dealt).toBeCloseTo(1, 2);
        });
    test("relancer l'attaque n'efface pas le déplacement", () => {
        const b = prepare({
            patch,
            champion: "vayne",
            level: 13,
            items: ["3036", "3179", "6696", "1086"],
            boots: "3006",
            runes: { keystone: "lames", slot: "fin" },
        });
        const time = (uptime: number) =>
            simulate(b, targets(13, 3)[1], { ...CONDITIONS[0], uptime }, "Q")
                .pace;
        expect(time(0.5) / time(1)).toBeGreaterThan(1.8);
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

describe("combats tirés au sort", () => {
    test("retombent en moyenne sur le calcul sans hasard", () => {
        const b = build("kaisa", ["3032", "3036", "6676"]);
        const target = targets(13, 3)[1];
        const plain = { ...CONDITIONS[0], uptime: 0.75 };
        const random = seeded(7);
        const deals = Array.from(
            { length: 4000 },
            () => simulate(b, target, plain, "QE", { random }).damage[0],
        );
        const average = deals.reduce((s, x) => s + x, 0) / deals.length;
        const expectedDamage = simulate(b, target, plain, "QE").damage[0];
        expect(average / expectedDamage).toBeGreaterThan(0.95);
        expect(average / expectedDamage).toBeLessThan(1.05);
    });
    test("sont reproductibles et bornés", () => {
        const b = build("kaisa", ["3032", "3036", "6676"]);
        const run = () => fights(b, targets(13, 3)[0], scenes(300));
        const [a, c] = [run(), run()];
        expect(a.kills).toEqual(c.kills);
        expect(a.good).toBeLessThan(a.median);
        expect(a.median).toBeLessThan(a.bad);
        expect(a.within[0]).toBeLessThanOrEqual(a.within[3]);
    });
});

describe("économie", () => {
    const path = {
        starter: "1086",
        order: ["3032", "3036", "3006", "6676"],
        runes,
    };
    const golds = Array.from({ length: 200 }, (_, i) => 500 + 60 * i);
    test("ne dépense jamais plus que l'or gagné, ni plus de six cases", () => {
        let last = 0;
        for (const p of curve(patch, "kaisa", path, golds)) {
            const price = p.items.reduce(
                (s, id) => s + patch.items[id].gold,
                0,
            );
            expect(price).toBeLessThanOrEqual(p.gold);
            expect(p.left).toBeGreaterThanOrEqual(0);
            expect(p.items.length).toBeLessThanOrEqual(6);
            expect(price).toBeGreaterThanOrEqual(last);
            last = price;
        }
    });
    test("le palier à deux objets laisse entrer Yun Tal, Dominik et jambières", () => {
        const cost = ["3032", "3036", "3006"].reduce(
            (s, id) => s + patch.items[id].gold,
            0,
        );
        expect(cost).toBe(7400);
        expect(STAGES[0].gold).toBeGreaterThanOrEqual(cost);
    });
    test("l'arc de Doran suffit à faire évoluer le E avec Yun Tal, Dominik et Percepteur", () => {
        const items = ["3032", "3036", "6676"];
        expect(build("kaisa", items).evolved.E).toBe(false);
        expect(build("kaisa", [...items, "1086"]).evolved.E).toBe(true);
        const reached = thresholds(patch, "kaisa", path);
        expect(reached.Q!.gold).toBeLessThan(reached.E!.gold);
    });
});

test("la frontière ne garde que des builds jamais battus partout", () => {
    const base = Object.fromEntries(
        Object.keys(INDICATORS).map((k) => [k, 1]),
    ) as Indicators;
    const worse = { value: { ...base, burst: 0.9 } };
    const other = { value: { ...base, burst: 0.9, range: 2 } };
    const top = { value: base };
    expect(pareto([worse, other, top])).toEqual([other, top]);
});
