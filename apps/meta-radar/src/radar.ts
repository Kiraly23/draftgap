import {
    baskets,
    LEVEL,
    leftover,
    optimum,
    setupOf,
    type Final,
} from "./budget";
import type { Patch } from "./data";
import { BUDGET, chargeAt } from "./economy";
import { compatible, offensiveItems } from "./items";
import { seeded } from "./montecarlo";
import { bestPath, curve } from "./progress";
import { RUNES } from "./scenarios";
import { BOOTS, mean } from "./search";
import { prepare, simulate, type Build } from "./simulate";
import { fight, score, SITUATIONS, type Situation } from "./situations";
import { STUDY } from "./study";

export const RADAR: Record<string, { name: string; popular: string[] }> = {
    ...STUDY,
    tristana: { name: "Tristana", popular: ["3032", "6675", "3031"] },
    sivir: { name: "Sivir", popular: ["3032", "6675", "3031"] },
};

// Gagnants des duels de RAPPORT.md. Ils servent de points de départ pour les
// substitutions, sans présumer qu'ils tiennent en combat de groupe.
const DUEL: Record<string, string[]> = {
    kaisa: ["3032", "3036", "6676"],
    kogmaw: ["2510", "3137", "4645"],
    jinx: ["3032", "3036", "6676"],
    xayah: ["3032", "3036", "6676"],
    vayne: ["3036", "6676", "6699"],
    ezreal: ["2523", "3032", "3036"],
    // Pour les nouveaux profils, témoin critique, sans palmarès de duel.
    tristana: ["3032", "3036", "6676"],
    sivir: ["3032", "3036", "6676"],
};

/** Quatre durées d'un même combat ne doivent pas lui donner quatre voix. */
export const family = (name: string) => {
    if (name.startsWith("Burst ")) return "Burst";
    if (/^Combat \d/.test(name)) return "Combats successifs";
    if (name.startsWith("Support ")) return "Avec support";
    return name;
};
export function balanced(values: number[], situations = SITUATIONS) {
    if (values.length !== situations.length || !values.length)
        throw new Error("Une mesure par situation est nécessaire");
    const groups = new Map<string, number[]>();
    situations.forEach((s, i) => {
        if (!Number.isFinite(values[i]) || values[i] <= 0)
            throw new Error("Mesure invalide pour " + s.name);
        const key = family(s.name);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key)!.push(values[i]);
    });
    return mean([...groups.values()].map(mean));
}
const time = (b: Build) => balanced(SITUATIONS.map((s) => score(b, s)));
const key = (ids: string[]) => [...ids].sort().join("/");

/** Tous les remplacements d'un seul objet dans les deux trios de départ. */
export function candidates(patch: Patch, champion: string) {
    const pool = offensiveItems(patch);
    const found = new Map<string, string[]>();
    for (const seed of [RADAR[champion].popular, DUEL[champion]]) {
        for (let at = 0; at < seed.length; at++)
            for (const id of pool) {
                const items = seed.with(at, id);
                if (new Set(items).size !== 3 || found.has(key(items)))
                    continue;
                if (!compatible(items.map((item) => patch.items[item])))
                    continue;
                if (!BOOTS.some((boot) => leftover(patch, items, boot) >= 0))
                    continue;
                found.set(key(items), items);
            }
    }
    return [...found.values()];
}

/** Tri rapide à départ fixe, avant d'examiner tous les achats des finalistes. */
function screen(patch: Patch, champion: string, items: string[]) {
    let fastest = Infinity;
    for (const boots of BOOTS) {
        if (leftover(patch, items, boots) < 0) continue;
        const b = prepare({
            patch,
            champion,
            items: [...items, "1086"],
            boots,
            level: LEVEL,
            runes: RUNES[0],
            charge: chargeAt(patch, items),
        });
        for (const runes of RUNES)
            fastest = Math.min(fastest, time({ ...b, runes }));
    }
    return fastest;
}

/** Même optimisation pour la référence et pour chaque candidat. */
export function equip(patch: Patch, champion: string, items: string[]) {
    const options = BOOTS.flatMap(
        (boot) =>
            optimum(patch, champion, items, boot, RUNES, 0, baskets, time) ??
            [],
    );
    if (!options.length) throw new Error("Trio hors budget " + key(items));
    const selected = options.sort((a, b) => a.pace - b.pace)[0];
    const path = bestPath(patch, champion, selected, [selected.starter])[0];
    // On garde le même départ et les mêmes runes du début à la fin.
    // Les composants en surplus sont achetés uniquement après le trio.
    const [point] = curve(patch, champion, path.path, [BUDGET]);
    const final = { ...selected, charge: point.charge };
    const build = prepare(setupOf(patch, champion, final));
    return {
        final,
        order: path.path.order,
        early: path.score,
        pace: time(build),
    };
}
export type Loadout = ReturnType<typeof equip>;

/** Candidats sélectionnés avant tout tirage de contrôle. */
export async function search(patch: Patch, champion: string, width = 8) {
    const entries = candidates(patch, champion);
    const reference = RADAR[champion].popular;
    const ranked: { items: string[]; pace: number }[] = [];
    for (const items of entries) {
        if (key(items) === key(reference)) continue;
        ranked.push({ items, pace: screen(patch, champion, items) });
        // Laisser la surveillance de la partie Windows reprendre la main.
        if (ranked.length % 20 === 0) await Bun.sleep(0);
    }
    const shortlist = ranked.sort((a, b) => a.pace - b.pace).slice(0, width);
    if (!shortlist.some((x) => key(x.items) === key(DUEL[champion])))
        shortlist.push({ items: DUEL[champion], pace: Infinity });
    const previous = ["6676", "3032", "3036"];
    if (
        champion === "vayne" &&
        !shortlist.some((x) => key(x.items) === key(previous))
    )
        shortlist.push({ items: previous, pace: Infinity });
    const finalists: Loadout[] = [];
    for (const { items } of shortlist) {
        finalists.push(equip(patch, champion, items));
        await Bun.sleep(0);
    }
    // Le temps de mise à mort sans hasard ne sert qu'au premier tri.
    // Départager avec la métrique publiée, sur d'autres tirages.
    const rankedFinals = finalists
        .map((entry) => {
            const build = prepare(setupOf(patch, champion, entry.final));
            const dps = balanced(
                SITUATIONS.map(
                    (s, i) =>
                        sample(build, s, SELECTION_TRIALS, selectionSeed(i))
                            .dps,
                ),
            );
            return { entry, dps };
        })
        .sort((a, b) => b.dps - a.dps);
    return {
        count: entries.length,
        reference: equip(patch, champion, reference),
        duel: finalists.find(
            (entry) => key(entry.final.items) === key(DUEL[champion]),
        )!,
        winner: rankedFinals[0].entry,
        finalists: finalists.length,
    };
}

/** Dégâts effectivement infligés par seconde. Une mort ou une fuite ne
 * raccourcit pas le dénominateur. Seul un nettoyage complet arrête le chrono. */
export function sample(
    b: Build,
    s: Situation,
    n: number,
    seed: number,
    rotation = fight(b, s).rotation,
) {
    let damage = 0,
        seconds = 0,
        survived = 0;
    for (let i = 0; i < n; i++) {
        const draw = seeded(seed + i);
        const vary = (x: number) => x * (0.9 + 0.2 * draw());
        const foes = s.foes.map((f) => ({
            ...f,
            hp: vary(f.hp),
            armor: vary(f.armor),
            mr: vary(f.mr),
        }));
        const condition = {
            ...s.condition,
            uptime: Math.min(1, vary(s.condition.uptime)),
            accuracy: Math.min(1, vary(s.condition.accuracy)),
        };
        const o = simulate(b, foes[0], condition, rotation, {
            ...s.options,
            next: foes.slice(1),
            random: seeded(seed + i + 1_000_000),
        });
        damage += o.damage[2];
        seconds += o.killed ? Math.max(o.end, 0.05) : s.options.length!;
        if (o.alive) survived++;
    }
    return { dps: damage / seconds, survival: survived / n };
}
export const TRIALS = 400;
export const seedFor = (index: number) => 71501 + 10000 * index;
export const SELECTION_TRIALS = 120;
export const selectionSeed = (index: number) => seedFor(index) + 5000;
export function validate(
    patch: Patch,
    champion: string,
    final: Final,
    n = TRIALS,
) {
    const build = prepare(setupOf(patch, champion, final));
    return SITUATIONS.map((s, i) => sample(build, s, n, seedFor(i)));
}
/** Survie à pression plus faible et plus forte, sans changer l'équipement. */
export function pressure(
    patch: Patch,
    champion: string,
    final: Final,
    n = TRIALS,
) {
    const b = prepare(setupOf(patch, champion, final));
    return SITUATIONS.flatMap((s, index) => {
        const t = s.options.threat;
        if (!t) return [];
        return [
            {
                name: s.name,
                hp: b.hp,
                survival: [0.9, 1, 1.1].map((factor) => {
                    const threat = {
                        ...t,
                        physical: t.physical * factor,
                        magic: t.magic * factor,
                    };
                    const scene = { ...s, options: { ...s.options, threat } };
                    return sample(b, scene, n, seedFor(index)).survival;
                }),
            },
        ];
    });
}
export function compare(
    a: ReturnType<typeof validate>,
    b: ReturnType<typeof validate>,
) {
    const ratios = a.map((v, i) => v.dps / b[i].dps);
    const overall = balanced(ratios);
    const worst = ratios.indexOf(Math.min(...ratios));
    const best = ratios.indexOf(Math.max(...ratios));
    return {
        ratios,
        overall,
        worst,
        best,
        ahead: ratios.filter((r) => r > 1.02).length,
        behind: ratios.filter((r) => r < 0.98).length,
        survival: Math.min(...a.map((v, i) => v.survival - b[i].survival)),
    };
}
