import { describe, expect, test } from "bun:test";
import { atLevel, loadPatch } from "./data";
import { compile, hashName } from "./formulas";
import { compatible, MODELLED, OMITTED, offensiveItems } from "./items";
import { INDICATORS, pareto, type Indicators } from "./indicators";
import { fights, scenes, seeded } from "./montecarlo";
import {
    baskets,
    bounder,
    leftover,
    margin,
    ranked,
    optimum,
    price,
} from "./budget";
import { goldAt, muramanaAt, QUEST, slotsAt, START, yunTalAt } from "./economy";
import { cheapestEvolution, curve, thresholds } from "./progress";
import { CONDITIONS, RUNES, STAGES, targets, type Runes } from "./scenarios";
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
    cyclo: "6699",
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

describe("prévisions du protocole d'entraînement de Kai'Sa en 16.24", () => {
    const practice = (items: string[]) =>
        prepare({
            patch,
            champion: "kaisa",
            level: 13,
            items,
            boots: "3006",
            runes,
            alacrity: false,
        });
    const kraken = practice(["6672", "3124", "3302"]);
    const crit = ["3032", "3036", "6676"];
    const dummy = { name: "mannequin", hp: 5000, bonusHp: 0, armor: 0, mr: 0 };

    test("fiche hors combat, sans Alacrité ni bonus temporaire", () => {
        const sheet = (b: typeof kraken) => [
            Math.round(b.baseAd + b.bonusAd),
            Number((b.champion.attackSpeed + b.bonusAs * b.champion.attackSpeedRatio).toFixed(2)),
            b.evolved.Q,
            b.evolved.E,
        ];
        expect(sheet(kraken)).toEqual([198, 1.67, true, true]);
        expect(sheet(practice(crit))).toEqual([228, 1.32, true, false]);
        expect(sheet(practice([...crit, "1086"]))).toEqual([235, 1.41, true, true]);
    });

    test("Q évolué seul sur une cible isolée", () => {
        const q = simulate(kraken, dummy, CONDITIONS[0], "Q", { length: 0.01 });
        expect(q.attacks).toBe(0);
        expect(Math.round(q.damage[2])).toBe(601);
    });

    test("le Kraken est amplifié par les PV perdus avant son déclenchement", () => {
        const three = (b: typeof kraken) => {
            const r = simulate(b, dummy, CONDITIONS[0], "", { length: 1.5 });
            expect(r.attacks).toBe(3);
            return r.damage[2];
        };
        const damage = three(kraken);
        const beforeProc = three({ ...kraken, kraken: null });
        expect(damage - beforeProc).toBeCloseTo(140 * (1 + 0.75 * beforeProc / dummy.hp), 3);
        expect(Math.round(damage)).toBe(1073);
    });
});

describe("simulateur", () => {
    test("Vayne recharge sa roulade au tir renforcé et perd le bonus après 3 s", () => {
        const base = prepare({
            patch,
            champion: "vayne",
            level: 13,
            items: [],
            boots: "",
            runes,
        });
        const foe = { name: "", hp: 5000, bonusHp: 0, armor: 0, mr: 0 };
        // Une attaque toutes les quatre secondes pour isoler les relances.
        const shoot = (length: number, windup = 0.1) =>
            simulate(
                {
                    ...base,
                    bonusAs: 0,
                    champion: {
                        ...base.champion,
                        windup,
                        attackSpeed: 0.25,
                        attackSpeedRatio: 0,
                    },
                },
                foe,
                CONDITIONS[0],
                "Q",
                { length },
            );
        // Roulade de 0,25 s et préparation de 0,4 s, puis 2 s de recharge.
        expect(shoot(3.2).attacks).toBe(1);
        expect(shoot(3.31).attacks).toBe(2);
        const ad = base.baseAd + base.bonusAd;
        expect(shoot(1).split[0]).toBeCloseTo(2.25 * ad, 4);
        expect(shoot(4, 0.875).split[0]).toBeCloseTo(ad, 4);
    });
    test("un sort doit finir dans la fenêtre et avant la mort du tireur", () => {
        const ezreal = build("ezreal", ["3078", "3004", "3161"]);
        const shoot = (length: number, physical = 0) =>
            simulate(ezreal, targets(13, 3)[0], CONDITIONS[0], "Q", {
                length,
                threat: { from: 0, to: 1, physical, magic: 0 },
            });
        const early = shoot(0.1);
        expect(early.end).toBe(0.1);
        expect(early.damage[2]).toBe(0);
        expect(shoot(0.25).damage[2]).toBeGreaterThan(0);
        const dead = shoot(2, 30_000);
        expect(dead.alive).toBe(false);
        expect(dead.damage[2]).toBe(0);
    });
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
    test("la létalité du Cyclosabre compte pour ses propres dégâts", () => {
        const b = build("vayne", ["6699"]);
        const hp = 1000;
        const first = (armor: number) => {
            const cyclosword = { ...b.cyclosword!, share: 0 };
            const foe = { name: "", hp, bonusHp: 0, armor, mr: 0 };
            const damage = (x: typeof b) =>
                simulate(x, foe, { ...CONDITIONS[0], uptime: 0.01 }, "", {
                    length: 1,
                }).damage[0];
            return damage(b) - damage({ ...b, cyclosword });
        };
        // 10 + 12 de létalité annulent 22 d'armure : 6 % des PV en entier.
        expect(first(22)).toBeCloseTo(0.06 * hp, 5);
    });
    test("relancer l'attaque n'efface pas le déplacement", () => {
        const base = prepare({
            patch,
            champion: "vayne",
            level: 13,
            items: ["3036", "3179", "6696", "1086"],
            boots: "3006",
            runes: { keystone: "tempo", slot: "fin" },
        });
        const b = {
            ...base,
            champion: {
                ...base.champion,
                windup: 0.1,
                attackSpeed: 1,
                attackSpeedRatio: 0,
            },
        };
        // Premier tir à 0,35 s. À 20 % de disponibilité, le déplacement
        // dure 4 s. Même avec un Q prêt, le second tir arrive à 4,45 s.
        const shots = (length: number, uptime = 0.2) =>
            simulate(b, targets(13, 3)[1], { ...CONDITIONS[0], uptime }, "Q", {
                length,
            }).attacks;
        expect(shots(4.44)).toBe(1);
        expect(shots(4.46)).toBe(2);
        expect(shots(3.46, 0.25)).toBe(2);
    });
    test("plus d'accélération ne ralentit pas Vayne", () => {
        // Le Q partait juste avant un tir et faisait perdre ce tir : 10 points
        // d'accélération allongeaient alors le combat de 37 %.
        const hybrid = [
            "Pistolame Hextech",
            "Brise-coques",
            "Cœur de l'aube",
        ].map(
            (name) =>
                Object.entries(patch.items).find(
                    ([, item]) => item.nameFr === name,
                )![0],
        );
        const time = (haste: number) => {
            const items = {
                ...patch.items,
                x: {
                    ...patch.items["1036"],
                    groups: [],
                    stats: {
                        mFlatPhysicalDamageMod: 30,
                        mPercentAttackSpeedMod: 0.45,
                        mFlatCritChanceMod: 0.15,
                        mFlatMagicDamageMod: 45,
                        mAbilityHasteMod: haste,
                    },
                },
            };
            const b = prepare({
                patch: { ...patch, items },
                champion: "vayne",
                level: 13,
                items: [...hybrid, "x"],
                boots: "3006",
                runes: { keystone: "conquérant", slot: "début" },
            });
            return best(b, targets(13, 3)[2], CONDITIONS[1]).pace;
        };
        for (const haste of [5, 10, 20, 30, 40])
            expect(time(haste) / time(0)).toBeLessThan(1.05);
    });
    test("Yun Tal et la Muramana se chargent séparément", () => {
        const make = (charge: { yunTal: number; muramana: number }) =>
            prepare({
                patch,
                champion: "ezreal",
                level: 13,
                items: ["3032", "3004"],
                boots: "3006",
                runes,
                charge,
            });
        const [none, sharp, full] = [
            { yunTal: 0, muramana: 1 },
            { yunTal: 1, muramana: 0 },
            { yunTal: 1, muramana: 1 },
        ].map(make);
        const plain = CONDITIONS[0];
        const deal = (b: typeof none) =>
            simulate(b, targets(13, 3)[2], plain, "Q").damage[0];
        // Sans cumul de Yun Tal, la Muramana ajoute toujours ses dégâts.
        expect(none.yunTalCrit).toBe(0);
        expect(sharp.yunTalCrit).toBeCloseTo(0.25);
        expect(none.muramana).toBe(1);
        expect(full.mana - sharp.mana).toBe(500);
        expect(deal(full)).toBeGreaterThan(deal(sharp) * 1.03);
        expect(deal(full)).toBeGreaterThan(deal(none) * 1.03);
    });
    test("Déluge de lames profite à l'attaque qui le déclenche", () => {
        const b = (keystone: Runes["keystone"]) =>
            prepare({
                patch,
                champion: "jinx",
                level: 13,
                items: ["3031"],
                boots: "3006",
                runes: { keystone, slot: "début" },
            });
        const wall = { ...targets(13, 3)[2], hp: 1e6, bonusHp: 0 };
        const hits = (keystone: Runes["keystone"], length: number) =>
            simulate(b(keystone), wall, CONDITIONS[0], "", { length });
        // Dégâts bruts dès le premier coup.
        expect(hits("lames", 1).split[2]).toBeGreaterThan(0);
        expect(hits("lames", 3).attacks).toBeGreaterThan(
            hits("conquérant", 3).attacks,
        );
        // Trois lames, puis dix secondes d'attente.
        const raw = hits("lames", 9).split[2];
        expect(raw).toBeCloseTo(hits("lames", 5).split[2]);
    });
    test("les cumuls de combat se perdent sans attaquer", () => {
        const b = {
            ...build("jinx", ["3124"]),
            runes: { keystone: "conquérant", slot: "fin" } as Runes,
        };
        const wall = { ...targets(13, 3)[2], hp: 1e6, bonusHp: 0 };
        const run = (pause: number) =>
            simulate(b, wall, CONDITIONS[0], "", {
                length: 8 + pause,
                breaks: [[4, 4 + pause]],
            });
        // Même temps d'attaque ; la Lame enragée retombe après 4 s sans coup.
        expect(run(4.5).damage[2] / run(3).damage[2]).toBeLessThan(0.985);
    });
    test("le Q d'Ezreal fait avancer le Tueur de krakens et la Lame enragée", () => {
        const wall = { ...targets(13, 3)[2], hp: 1e6, bonusHp: 0 };
        const gain = (id: string) => {
            const deal = (items: string[], rotation: string) =>
                simulate(
                    build("ezreal", items),
                    wall,
                    CONDITIONS[0],
                    rotation,
                    {
                        length: 15,
                    },
                ).damage[2];
            return (
                deal([id], "Q") -
                deal([], "Q") -
                (deal([id], "") - deal([], ""))
            );
        };
        expect(gain("6672")).toBeGreaterThan(0);
        expect(gain("3124")).toBeGreaterThan(0);
    });
    test("le bonus de Dominik suit les PV supplémentaires, sur tous les dégâts", () => {
        const wall = { ...targets(13, 3)[2], hp: 1e6, armor: 0, mr: 0 };
        const deal = (bonusHp: number) =>
            simulate(
                prepare({
                    patch,
                    champion: "vayne",
                    level: 13,
                    items: ["3036"],
                    boots: "",
                    runes,
                }),
                { ...wall, bonusHp },
                CONDITIONS[0],
                "",
            );
        const [none, much] = [deal(0), deal(5000)];
        const ratio = much.damage[2] / none.damage[2];
        expect(ratio).toBeGreaterThan(1.1);
        for (const kind of [0, 2])
            expect(much.split[kind] / none.split[kind]).toBeCloseTo(ratio, 2);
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
    test("ne dépense jamais plus que l'or gagné, ni plus que l'inventaire", () => {
        for (const p of curve(patch, "kaisa", path, golds)) {
            const price = p.items.reduce(
                (s, id) => s + patch.items[id].gold,
                0,
            );
            expect(price).toBeLessThanOrEqual(p.gold);
            expect(p.left).toBeGreaterThanOrEqual(0);
            const boots = p.items.some((id) => patch.items[id].boots);
            expect(p.items.length).toBeLessThanOrEqual(
                slotsAt(p.minute, boots),
            );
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
    test("la quête libère la case des bottes, pas avant", () => {
        expect(slotsAt(QUEST - 1, true)).toBe(6);
        expect(slotsAt(QUEST, true)).toBe(7);
        expect(slotsAt(QUEST, false)).toBe(6);
    });
    test("Yun Tal se charge avec le temps, selon le rythme", () => {
        const at = (minute: number) =>
            curve(patch, "jinx", { ...path, order: ["3032", "3036"] }, [
                goldAt(minute),
            ])[0].charge.yunTal;
        const points = curve(
            patch,
            "jinx",
            { ...path, order: ["3032", "3036"] },
            [9, 12, 15, 18, 24].map(goldAt),
        ).map((p) => p.charge.yunTal);
        expect(at(9)).toBeLessThan(0.3);
        expect(points).toEqual([...points].sort((a, b) => a - b));
        expect(points.at(-1)).toBe(1);
        expect(yunTalAt(12, 15, "lent")).toBeLessThan(
            yunTalAt(12, 15, "rapide"),
        );
        expect(yunTalAt(12, 12)).toBe(0);
        expect(muramanaAt(12, 12)).toBeLessThan(muramanaAt(12, 15));
    });
    test("deux objets de départ donnent le même or à dépenser", () => {
        for (const starter of ["1086", "1055"]) {
            const [p] = curve(
                patch,
                "jinx",
                { starter, order: ["3031"], runes },
                [START + patch.items["3031"].gold],
            );
            expect(p.items).toContain("3031");
        }
        // Le build populaire d'Ezreal entre sans or offert.
        expect(leftover(patch, ["3078", "3004", "3161"], "3006")).toBe(17);
    });
    test("Percepteur, Yun Tal, Jambières, Lame et Dague font évoluer le E", () => {
        const make = (items: string[]) =>
            prepare({
                patch,
                champion: "kaisa",
                level: 11,
                items,
                boots: "3006",
                runes,
            }).evolved.E;
        expect(make(["6676", "3032", "1055", "1042"])).toBe(true);
        expect(make(["6676", "3032", "1055"])).toBe(false);
        // L'arc de Doran suffit, sans la dague.
        expect(make(["6676", "3032", "1086"])).toBe(true);
        // Revendre la dague fait perdre l'évolution.
        expect(price(patch, ["6676", "3032", "3006", "1042"])).toBe(7350);
    });
    test("un détour sert dans l'objet suivant ou se revend à perte", () => {
        const order = ["6676", "3032", "3006", "3036"];
        const run = (items: string[], at: number) =>
            curve(
                patch,
                "kaisa",
                { starter: "1055", order, runes, detour: { at, items } },
                golds,
            );
        for (const points of [run(["1042"], 2), run(["1037"], 3)])
            for (const p of points) {
                const worth = price(patch, p.items);
                expect(worth + p.left + p.lost).toBeLessThanOrEqual(
                    p.gold + 1e-6,
                );
                expect(p.left).toBeGreaterThanOrEqual(-1e-6);
            }
        // La dague entre dans les jambières : rien n'est perdu.
        expect(run(["1042"], 2).at(-1)!.lost).toBe(0);
        expect(run(["1042", "1042"], 3).at(-1)!.lost).toBeGreaterThan(0);
    });
    for (const [starter, q, e, both] of [
        ["1055", 3100, 3500, 5550],
        ["1086", 3375, 2800, 5300],
    ] as const)
        test(`les trois seuils gardent le départ annoncé (${starter})`, () => {
            for (const [ad, speed, gold] of [
                [true, false, q],
                [false, true, e],
                [true, true, both],
            ] as const) {
                const found = cheapestEvolution(patch, { ad, speed }, starter)!;
                expect(found.gold).toBe(gold);
                expect(found.items.filter((id) => patch.items[id].part === "départ"))
                    .toEqual([starter]);
                expect(found.items.length).toBeLessThanOrEqual(6);
                expect(compatible(found.items.map((id) => patch.items[id]))).toBe(true);
                expect(START + price(patch, found.items.slice(1))).toBeLessThanOrEqual(found.gold);
                const b = build("kaisa", found.items, found.level, "");
                if (ad) expect(b.evolved.Q).toBe(true);
                if (speed) expect(b.evolved.E).toBe(true);
            }
        });
    test("l'évolution la moins chère est vraiment acquise", () => {
        const goal = { ad: false, speed: true };
        const found = cheapestEvolution(patch, goal, "1086")!;
        const b = prepare({
            patch,
            champion: "kaisa",
            level: found.level,
            items: found.items,
            boots: "",
            runes,
        });
        expect(b.evolved.E).toBe(true);
        expect(found.items.length).toBeLessThanOrEqual(6);
        const path = {
            starter: "1086",
            order: ["3032", "3006", "3036"],
            runes,
        };
        expect(found.gold).toBeLessThanOrEqual(
            thresholds(patch, "kaisa", path).E!.gold,
        );
    });
});

describe("recherche conjointe", () => {
    test("la borne et les achats écartés ne cachent pas de meilleur build", () => {
        const bound = bounder(patch, "jinx");
        const items = ["3032", "3036", "6676"];
        const all = optimum(
            patch,
            "jinx",
            items,
            "3006",
            undefined,
            0,
            baskets,
        )!;
        const quick = optimum(patch, "jinx", items, "3006")!;
        expect(quick[0].pace).toBeCloseTo(all[0].pace, 6);
        const bounds = bound(items, "3006");
        for (const f of all)
            expect(bounds[RUNES.indexOf(f.runes)] / f.pace).toBeLessThan(
                margin("jinx"),
            );
    });
});

test("la liste générale garde aussi tous ceux à 10 % du meilleur", () => {
    const list = Array.from({ length: 300 }, (_, i) => ({
        pace: 1 + i / 1000,
    }));
    expect(ranked("tous", list)).toHaveLength(112);
    expect(
        ranked(
            "tous",
            list.map((x, i) => ({ pace: x.pace + i })),
        ),
    ).toHaveLength(100);
    expect(ranked("sans Yun Tal", list)).toHaveLength(5);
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
