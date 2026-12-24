import type { Item, Patch } from "./data";
import { BUDGET, chargeAt, minuteAt, slotsAt, START } from "./economy";
import { compatible, offensiveItems } from "./items";
import {
    CONDITIONS,
    RUNES,
    targets,
    type Charge,
    type Runes,
} from "./scenarios";
import { BOOTS, mean, STARTERS } from "./search";
import { best, prepare, type Build } from "./simulate";

const USEFUL = [
    "mFlatPhysicalDamageMod",
    "mPercentAttackSpeedMod",
    "mFlatCritChanceMod",
    "mFlatMagicDamageMod",
    "mPercentArmorPenetrationMod",
    "mPercentMagicPenetrationMod",
    "PhysicalLethality",
];
/** Composants dont l'effet de dégâts est calculé, en plus des statistiques. */
const ACTIVE = ["3057", "1043", "3144", "3145", "3147"];
export const components = (patch: Patch) =>
    Object.entries(patch.items)
        .filter(
            ([id, item]) =>
                item.part === "composant" &&
                !item.boots &&
                (id === "3057" || USEFUL.some((s) => item.stats[s])),
        )
        .map(([id]) => id);
export const price = (patch: Patch, items: string[]) =>
    items.reduce((sum, id) => sum + patch.items[id].gold, 0);

export type Final = {
    items: string[];
    boots: string;
    starter: string;
    /** Composants achetés avec l'or restant. */
    extras: string[];
    left: number;
    runes: Runes;
    charge: Charge;
    pace: number;
};
export const LEVEL = 13;
const foes = targets(LEVEL, 3);
export const holdings = (f: Final) => [...f.items, f.starter, ...f.extras];
export const setupOf = (patch: Patch, champion: string, f: Final) => ({
    patch,
    champion,
    level: LEVEL,
    items: holdings(f),
    boots: f.boots,
    runes: f.runes,
    charge: f.charge,
});

/** Or qui reste après les objets et les bottes, pour tous le même total. */
export const leftover = (patch: Patch, items: string[], boots: string) =>
    BUDGET - START - price(patch, [...items, boots]);
/** Cases libres à ce moment : la quête a rendu celle des bottes. */
export const freeSlots = (items: number) =>
    slotsAt(minuteAt(BUDGET), true) - 1 - items - 1;

/** Tous les achats possibles avec cet or, y compris aucun. */
export function baskets(patch: Patch, gold: number, slots: number) {
    const parts = components(patch);
    const found: string[][] = [];
    const walk = (from: number, list: string[], left: number) => {
        found.push(list);
        if (list.length === slots) return;
        for (let i = from; i < parts.length; i++)
            if (patch.items[parts[i]].gold <= left)
                walk(i, [...list, parts[i]], left - patch.items[parts[i]].gold);
    };
    walk(0, [], gold);
    return found;
}

const statsOf = (patch: Patch, basket: string[]) => {
    const total: Record<string, number> = {};
    for (const id of basket)
        for (const [s, v] of Object.entries(patch.items[id].stats))
            total[s] = (total[s] ?? 0) + v;
    return total;
};
const known = new WeakMap<Patch, Map<string, string[][]>>();
/** Sans les achats qu'un autre, permis lui aussi, bat sur tous les points. */
export function usefulBaskets(patch: Patch, gold: number, slots: number) {
    let cache = known.get(patch);
    if (!cache) known.set(patch, (cache = new Map()));
    const key = `${gold}-${slots}`;
    const found = cache.get(key);
    if (found) return found;
    const kept: { basket: string[]; stats: Record<string, number> }[] = [];
    const keeps = (basket: string[]) =>
        basket.filter((id) => ACTIVE.includes(id) || patch.items[id].groups[0]);
    const beats = (a: (typeof kept)[number], b: (typeof kept)[number]) =>
        Object.entries(b.stats).every(([s, v]) => (a.stats[s] ?? 0) >= v) &&
        keeps(b.basket).every((id) => a.basket.includes(id)) &&
        // Un achat exclusif pourrait être refusé là où l'autre passe.
        a.basket.every(
            (id) => !patch.items[id].groups[0] || b.basket.includes(id),
        );
    for (const basket of baskets(patch, gold, slots)) {
        const next = { basket, stats: statsOf(patch, basket) };
        if (kept.some((k) => beats(k, next))) continue;
        for (let i = kept.length - 1; i >= 0; i--)
            if (beats(next, kept[i])) kept.splice(i, 1);
        kept.push(next);
    }
    const list = kept.map((k) => k.basket);
    cache.set(key, list);
    return list;
}

/**
 * Un objet fictif au moins aussi fort que tout achat possible avec cet or :
 * pour chaque statistique, le plus que l'on puisse en obtenir, toutes à la
 * fois. Il sert de borne : un build trop lent même avec lui est éliminé.
 */
function dream(patch: Patch, gold: number, slots: number) {
    const stats: Record<string, number> = {};
    for (const basket of baskets(patch, gold, slots)) {
        for (const [s, v] of Object.entries(statsOf(patch, basket)))
            stats[s] = Math.max(stats[s] ?? 0, v);
    }
    // Les deux objets de départ à la fois.
    for (const s of new Set(
        STARTERS.flatMap((id) => Object.keys(patch.items[id].stats)),
    ))
        stats[s] =
            (stats[s] ?? 0) +
            Math.max(...STARTERS.map((id) => patch.items[id].stats[s] ?? 0));
    const item: Item = {
        name: "borne",
        nameFr: "borne",
        gold: 0,
        boots: false,
        from: [],
        stats,
        groups: [],
        values: {},
        calcs: {},
    };
    return item;
}
export function bounder(patch: Patch, champion: string) {
    const world: Patch = { ...patch, items: { ...patch.items } };
    // Leurs statistiques sont déjà dans la borne : seul leur effet compte.
    for (const id of ACTIVE)
        world.items[id] = { ...patch.items[id], stats: {} };
    const known = new Set<string>();
    const ideal = (gold: number, slots: number) => {
        const id = `borne-${gold}-${slots}`;
        if (!known.has(id)) {
            world.items[id] = dream(patch, gold, slots);
            known.add(id);
        }
        return id;
    };
    const total = (ids: string[], stat: string) =>
        ids.reduce((sum, id) => sum + (world.items[id].stats[stat] ?? 0), 0);
    /** Les sens possibles des bonus adaptatifs, selon les achats. */
    const senses = (items: string[], extra: string) => {
        const [ad, ap] = ["mFlatPhysicalDamageMod", "mFlatMagicDamageMod"].map(
            (stat) => [total(items, stat), total([extra], stat)],
        );
        // La coiffe peut multiplier l'AP par 1,3.
        const sure = (["ad", "ap"] as const).filter((sense) =>
            sense === "ad"
                ? ad[0] + ad[1] >= ap[0]
                : (ap[0] + ap[1]) * 1.3 > ad[0],
        );
        return sure;
    };
    /** Temps qu'aucun achat ne peut battre, pour chaque choix de runes. */
    return (items: string[], boots: string) => {
        const gold = leftover(patch, items, boots);
        const slots = freeSlots(items.length);
        const active = ACTIVE.filter((id) => patch.items[id]?.gold <= gold);
        const bounds = RUNES.map(() => Infinity);
        const extra = ideal(gold, slots);
        // L'objet fictif donne de l'AD et de l'AP : il ne doit pas décider seul
        // du sens des bonus adaptatifs, qui peut rendre un vrai build meilleur.
        for (const adaptive of senses(items, extra)) {
            const build = prepare({
                patch: world,
                champion,
                level: LEVEL,
                items: [...items, ...active, extra],
                boots,
                runes: RUNES[0],
                charge: chargeAt(patch, items),
                adaptive,
            });
            RUNES.forEach((runes, r) => {
                const pace = mean(
                    foes.map(
                        (f) => best({ ...build, runes }, f, CONDITIONS[1]).pace,
                    ),
                );
                bounds[r] = Math.min(bounds[r], pace);
            });
        }
        return bounds;
    };
}

/** Meilleur départ, composants et runes ensemble, sans raccourci. */
export function optimum(
    patch: Patch,
    champion: string,
    items: string[],
    boots: string,
    runes: Runes[] = RUNES,
    gift = 0,
    choices = usefulBaskets,
    /** Temps à réduire ; celui des trois cibles si rien n'est précisé. */
    measure = (b: Build) =>
        mean(foes.map((f) => best(b, f, CONDITIONS[1]).pace)),
) {
    const gold = leftover(patch, items, boots) + gift;
    if (gold < 0) return;
    const charge = chargeAt(patch, items);
    const found = new Map<Runes, Final>();
    for (const extras of choices(patch, gold, freeSlots(items.length))) {
        const all = [...items, ...extras, boots].map((id) => patch.items[id]);
        if (!compatible(all)) continue;
        for (const starter of STARTERS) {
            const build = prepare({
                patch,
                champion,
                level: LEVEL,
                items: [...items, starter, ...extras],
                boots,
                runes: runes[0],
                charge,
            });
            for (const choice of runes) {
                const pace = measure({ ...build, runes: choice });
                if (pace < (found.get(choice)?.pace ?? Infinity))
                    found.set(choice, {
                        items,
                        boots,
                        starter,
                        extras,
                        left: gold - price(patch, extras),
                        runes: choice,
                        charge,
                        pace,
                    });
            }
        }
    }
    return [...found.values()].sort((a, b) => a.pace - b.pace);
}

/** Classements tenus ensemble : le général, et ceux où l'on retire un favori. */
export const LISTS: Record<
    string,
    {
        size: number;
        /** Garde aussi, au-delà, tous ceux à cette part de la meilleure vitesse. */
        within?: number;
        takes: (items: string[], runes: Runes) => boolean;
    }
> = {
    // Les compromis se cherchent parmi tous les builds à 90 % de la vitesse.
    tous: { size: 100, within: 0.9, takes: () => true },
    "sans Yun Tal": { size: 5, takes: (i) => !i.includes("3032") },
    "sans Dominik": { size: 5, takes: (i) => !i.includes("3036") },
    "sans Yun Tal ni Dominik": {
        size: 5,
        takes: (i) => !i.includes("3032") && !i.includes("3036"),
    },
    "sans Déluge de lames": {
        size: 5,
        takes: (_, r) => r.keystone !== "lames",
    },
    "sans aucun des trois": {
        size: 5,
        takes: (i, r) =>
            !i.includes("3032") &&
            !i.includes("3036") &&
            r.keystone !== "lames",
    },
};
/**
 * Écart toléré sur la borne, contrôlé au hasard à chaque recherche. Il est
 * constaté, pas prouvé : l'ordre des sorts et des attaques change avec les
 * statistiques, et un peu plus de vitesse d'attaque peut ralentir un combat.
 * Vayne, la plus sensible, a déjà dépassé la borne de 14 %.
 */
export const margin = (champion: string) => (champion === "vayne" ? 1.3 : 1.15);
export type Search = {
    /** Combinaisons qui tiennent dans le budget. */
    builds: number;
    /** Celles dont tous les achats et runes utiles ont été calculés. */
    solved: number;
    /** Contrôle au hasard : pire dépassement de la borne, et nombre de tirages. */
    worst: number;
    checked: number;
    lists: Record<string, Final[]>;
};

const empty = (): Search["lists"] =>
    Object.fromEntries(Object.keys(LISTS).map((k) => [k, []]));
export const limits = (lists: Search["lists"]) =>
    Object.fromEntries(
        Object.entries(LISTS).map(([name, l]) => [
            name,
            lists[name].length < l.size
                ? Infinity
                : Math.max(
                      lists[name][l.size - 1].pace,
                      l.within ? lists[name][0].pace / l.within : 0,
                  ),
        ]),
    );
/** Le classement d'une liste : les premiers, et ceux qui restent assez près. */
export const ranked = <T extends { pace: number }>(name: string, all: T[]) => {
    const { size, within } = LISTS[name];
    const list = [...all].sort((a, b) => a.pace - b.pace);
    return list.filter(
        (f, i) => i < size || (within && f.pace <= list[0].pace / within),
    );
};
export function enter(lists: Search["lists"], name: string, final: Final) {
    lists[name] = ranked(name, [...lists[name], final]);
    return lists[name].includes(final);
}

/**
 * Recherche accélérée, sans garantie d'être exacte : chaque build reçoit d'abord sa borne. Du plus prometteur
 * au moins prometteur, on calcule tous ses achats avec les runes dont la borne
 * passe encore. `share` annonce chaque entrée aux autres parties ; `shared`
 * donne leurs seuils : un build battu ailleurs n'est pas calculé ici.
 */
export async function search(
    patch: Patch,
    champion: string,
    part = 0,
    parts = 1,
    shared: Record<string, number> = {},
    share: (name: string, final: Final) => void = () => {},
) {
    const pool = offensiveItems(patch);
    const bound = bounder(patch, champion);
    const slack = margin(champion);
    const waiting: { items: string[]; boots: string; bounds: number[] }[] = [];
    let index = 0;
    for (let i = 0; i < pool.length; i++)
        for (let j = i + 1; j < pool.length; j++)
            for (let k = j + 1; k < pool.length; k++)
                for (const boots of BOOTS) {
                    if (index++ % parts !== part) continue;
                    const items = [pool[i], pool[j], pool[k]];
                    if (
                        leftover(patch, items, boots) < 0 ||
                        !compatible(
                            [...items, boots].map((x) => patch.items[x]),
                        )
                    )
                        continue;
                    waiting.push({ items, boots, bounds: bound(items, boots) });
                }
    waiting.sort((a, b) => Math.min(...a.bounds) - Math.min(...b.bounds));
    const lists = empty();
    let solved = 0;
    for (const { items, boots, bounds } of waiting) {
        const mine = limits(lists);
        const useful = RUNES.filter((runes, r) =>
            Object.entries(LISTS).some(
                ([name, l]) =>
                    l.takes(items, runes) &&
                    bounds[r] <=
                        Math.min(mine[name], shared[name] ?? Infinity) * slack,
            ),
        );
        if (!useful.length) continue;
        solved++;
        const finals = optimum(patch, champion, items, boots, useful)!;
        for (const [name, l] of Object.entries(LISTS)) {
            const top = finals.find((f) => l.takes(items, f.runes));
            if (top && enter(lists, name, top)) share(name, top);
        }
        // Laisse arriver les seuils des autres parties.
        await Bun.sleep(0);
    }
    // Contrôle : sur des builds pris au hasard, la borne tient-elle ?
    let worst = 0;
    const checked = Math.min(waiting.length, 25);
    for (let n = 0; n < checked; n++) {
        const { items, boots, bounds } =
            waiting[(n * 7919 + 13) % waiting.length];
        // Avec tous les achats, même ceux que la recherche a écartés.
        for (const f of optimum(
            patch,
            champion,
            items,
            boots,
            RUNES,
            0,
            baskets,
        )!)
            worst = Math.max(worst, bounds[RUNES.indexOf(f.runes)] / f.pace);
    }
    return {
        builds: waiting.length,
        solved,
        worst,
        checked,
        lists,
    } satisfies Search;
}
/** Les builds gardés, chacun une fois. */
export const keptBuilds = (lists: Search["lists"]) => [
    ...new Map(
        Object.values(lists)
            .flat()
            .map(({ items, boots }) => [`${items}|${boots}`, { items, boots }]),
    ).values(),
];
/**
 * Refait les classements avec tous les achats possibles pour chaque build
 * gardé. Le tri des achats en sous-estimait jusqu'à 6 % sur Vayne.
 */
export const relist = (solved: Final[][]): Search["lists"] =>
    Object.fromEntries(
        Object.entries(LISTS).map(([name, l]) => [
            name,
            ranked(
                name,
                solved.flatMap(
                    (finals) =>
                        finals.find((f) => l.takes(f.items, f.runes)) ?? [],
                ),
            ),
        ]),
    );
/** Réunit les parties calculées en parallèle. */
export const merge = (all: Search[]): Search => ({
    builds: all.reduce((s, x) => s + x.builds, 0),
    solved: all.reduce((s, x) => s + x.solved, 0),
    worst: Math.max(...all.map((x) => x.worst)),
    checked: all.reduce((s, x) => s + x.checked, 0),
    lists: Object.fromEntries(
        Object.keys(LISTS).map((name) => [
            name,
            ranked(
                name,
                all.flatMap((x) => x.lists[name]),
            ),
        ]),
    ),
});
