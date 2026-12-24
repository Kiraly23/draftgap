import type { Patch } from "./data";
import { CONDITIONS, targets, type Setup } from "./scenarios";
import { best, prepare } from "./simulate";

/** Un nombre par qualité, jamais additionnés entre eux. Plus grand = mieux. */
export const INDICATORS = {
    burst: "Dégâts en 3 s",
    sustained: "Vitesse contre un combattant",
    tank: "Vitesse contre un tank",
    physical: "Survie physique",
    magical: "Survie magique",
    move: "Vitesse de déplacement",
    range: "Portée",
    sustain: "Soins par seconde",
    evolutions: "Évolutions",
    robust: "Vitesse en conditions difficiles",
} as const;
export type Indicators = Record<keyof typeof INDICATORS, number>;

/** Effets utiles sans dégâts : listés, pas notés. */
export const UTILITY: Record<string, string> = {
    "3033": "réduit les soins",
    "6609": "réduit les soins",
    "3165": "réduit les soins",
    "3123": "réduit les soins",
    "3071": "réduit l'armure pour l'équipe",
    "3139": "retire les contrôles",
    "3116": "ralentit",
    "3157": "stase",
    "3026": "résurrection",
    "3102": "bloque une compétence",
    "3814": "bloque une compétence",
    "6673": "bouclier non compté",
    "3156": "bouclier non compté",
    "3053": "bouclier non compté",
    "3072": "bouclier non compté",
    "3302": "résistances non comptées",
    "3046": "traverse les unités",
};

export function indicators(patch: Patch, setup: Omit<Setup, "patch">) {
    const b = prepare({ patch, ...setup });
    const all = [...setup.items, ...(setup.boots ? [setup.boots] : [])].map(
        (id) => patch.items[id],
    );
    const sum = (stat: string) =>
        all.reduce((total, item) => total + (item.stats[stat] ?? 0), 0);
    const foes = targets(
        setup.level,
        setup.items.filter((id) => !patch.items[id].part).length,
    );
    const runs = CONDITIONS.slice(1).map((c) =>
        foes.map((foe) => best(b, foe, c)),
    );
    const speed = (list: { pace: number }[]) =>
        1 /
        Math.exp(list.reduce((s, r) => s + Math.log(r.pace), 0) / list.length);
    const fighter = runs[0][1];
    // Allonge gagnée en permanence, ou sur l'attaque chargée du Canon.
    const reach = setup.items.includes("3094")
        ? Math.min(150, 0.35 * b.champion.range)
        : 0;
    const armor =
        sum("mFlatArmorMod") +
        b.champion.armor[0] +
        growthOf(b.champion.armor[1], setup.level);
    const mr =
        sum("mFlatSpellBlockMod") +
        b.champion.mr[0] +
        growthOf(b.champion.mr[1], setup.level);
    const value: Indicators = {
        burst: fighter.damage[0],
        sustained: 1 / fighter.pace,
        tank: 1 / runs[0][2].pace,
        physical: b.hp * (1 + armor / 100),
        magical: b.hp * (1 + mr / 100),
        move:
            (b.champion.moveSpeed + sum("mFlatMovementSpeedMod")) *
            (1 + sum("mPercentMovementSpeedMod")),
        range: b.champion.range + reach,
        sustain: fighter.heal / Math.min(15, fighter.kill),
        evolutions: Object.values(b.evolved).filter(Boolean).length,
        robust: speed(runs[1]),
    };
    return { value, speed: speed(runs[0]), evolved: b.evolved };
}
const growthOf = (perLevel: number, level: number) =>
    perLevel * (level - 1) * (0.7025 + 0.0175 * (level - 1));

/** Vrai si `a` fait au moins aussi bien partout, et mieux quelque part. */
export function dominates(a: Indicators, b: Indicators) {
    let better = false;
    for (const key of Object.keys(INDICATORS) as (keyof Indicators)[]) {
        if (a[key] < b[key] * (1 - 1e-9)) return false;
        if (a[key] > b[key] * (1 + 1e-9)) better = true;
    }
    return better;
}
/** Builds qu'aucun autre ne bat sur tous les tableaux à la fois. */
export const pareto = <T extends { value: Indicators }>(list: T[]) =>
    list.filter(
        (x) => !list.some((y) => y !== x && dominates(y.value, x.value)),
    );
