import economy from "../data/economie.json";
import type { Patch } from "./data";
import { compatible } from "./items";
import { CONDITIONS, targets, type Runes } from "./scenarios";
import { best, prepare } from "./simulate";

/** Lecture entre deux points d'un tableau mesuré. */
const read = (table: number[][], x: number) => {
    const after = table.findIndex(([key]) => key >= x);
    if (after === 0) return table[0][1];
    if (after < 0) return table.at(-1)![1];
    const [[x0, y0], [x1, y1]] = [table[after - 1], table[after]];
    return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
};
/** Niveau moyen d'un ADC qui a déjà gagné cet or, et or médian par minute. */
export const levelAt = (gold: number) =>
    Math.max(1, Math.round(read(economy.niveauParOr, gold)));
export const goldAt = (minute: number) => read(economy.orParMinute, minute);
export const minuteAt = (gold: number) =>
    read(
        economy.orParMinute.map(([m, g]) => [g, m]),
        gold,
    );
/** Objets finis de la cible au même moment : hypothèse, à or voisin. */
export const foeItems = (gold: number) => Math.max(0, (gold - 1800) / 2900);

type Node = { id: string; parts: Node[]; owned: boolean };
const tree = (patch: Patch, id: string): Node => ({
    id,
    parts: patch.items[id].from
        .filter((part) => patch.items[part])
        .map((part) => tree(patch, part)),
    owned: false,
});
/** Prix restant : on déduit les composants déjà achetés. */
const missing = (patch: Patch, node: Node): number =>
    patch.items[node.id].gold - paid(patch, node);
const paid = (patch: Patch, node: Node): number =>
    node.parts.reduce(
        (sum, part) =>
            sum + (part.owned ? patch.items[part.id].gold : paid(patch, part)),
        0,
    );
const held = (node: Node): string[] =>
    node.owned ? [node.id] : node.parts.flatMap(held);
const buyable = (node: Node): Node[] =>
    node.owned ? [] : [node, ...node.parts.flatMap(buyable)];

export type Path = { starter: string; order: string[]; runes: Runes };
export type Point = {
    minute: number;
    gold: number;
    level: number;
    items: string[];
    /** Or non dépensé. */
    left: number;
    /** Temps moyen pour tuer les trois cibles, conditions réalistes. */
    pace: number;
    evolved: { Q: boolean; W: boolean; E: boolean };
};
const SLOTS = 6;
const cache = new WeakMap<Patch, Map<string, [number, Point["evolved"]]>>();

function power(
    patch: Patch,
    champion: string,
    items: string[],
    gold: number,
    level: number,
    runes: Runes,
) {
    let known = cache.get(patch);
    if (!known) cache.set(patch, (known = new Map()));
    const foe = foeItems(gold);
    const key = [
        champion,
        runes.keystone,
        runes.slot,
        level,
        foe.toFixed(3),
        ...[...items].sort(),
    ].join();
    let value = known.get(key);
    if (!value) {
        const b = prepare({ patch, champion, level, items, boots: "", runes });
        const paces = targets(level, foe).map(
            (t) => best(b, t, CONDITIONS[1]).pace,
        );
        value = [
            Math.exp(paces.reduce((s, x) => s + Math.log(x), 0) / 3),
            b.evolved,
        ];
        known.set(key, value);
    }
    return value;
}

/**
 * Puissance au fil de l'or. On achète les objets dans l'ordre, et entre deux
 * objets les composants du suivant qui aident le plus tout de suite. Rien n'est
 * revendu, sauf l'objet de départ quand l'inventaire est plein.
 */
export function curve(
    patch: Patch,
    champion: string,
    path: Path,
    golds: number[],
): Point[] {
    // 500 or de départ : l'objet, et le reste en potions.
    let spent = 500;
    let starter = path.starter ? [path.starter] : [];
    const done: string[] = [];
    let next = 0;
    let node = path.order[0] ? tree(patch, path.order[0]) : undefined;
    return golds.map((gold) => {
        const level = levelAt(gold);
        while (node) {
            const cash = gold - spent;
            const options = buyable(node).filter(
                (n) => missing(patch, n) <= cash,
            );
            if (!options.length) break;
            const states = options.map((option) => {
                option.owned = true;
                const items = [...done, ...held(node!)];
                option.owned = false;
                return { option, items };
            });
            // L'objet fini d'abord ; sinon le composant le plus utile.
            const usable = states.filter(
                (s) =>
                    // Un composant attend plutôt que de chasser l'objet de départ.
                    s.items.length + (s.option === node ? 0 : starter.length) <=
                        SLOTS &&
                    compatible(s.items.map((id) => patch.items[id])),
            );
            if (!usable.length) break;
            const whole = usable.find((s) => s.option === node);
            const chosen =
                whole ??
                usable
                    .map((s) => ({
                        ...s,
                        pace: power(
                            patch,
                            champion,
                            [...starter, ...s.items],
                            gold,
                            level,
                            path.runes,
                        )[0],
                    }))
                    .reduce((a, b) => (b.pace < a.pace ? b : a));
            spent += missing(patch, chosen.option);
            chosen.option.owned = true;
            if (starter.length + chosen.items.length > SLOTS) {
                spent -= 0.4 * patch.items[starter[0]].gold;
                starter = [];
            }
            if (whole) {
                done.push(node.id);
                next++;
                node = path.order[next]
                    ? tree(patch, path.order[next])
                    : undefined;
            }
        }
        const items = [...starter, ...done, ...(node ? held(node) : [])];
        const [pace, evolved] = power(
            patch,
            champion,
            items,
            gold,
            level,
            path.runes,
        );
        return {
            minute: minuteAt(gold),
            gold,
            level,
            items,
            left: gold - spent,
            pace,
            evolved,
        };
    });
}

/** De la 3e minute à la fin du troisième objet, à rythme d'or médian. */
export const MINUTES = Array.from({ length: 11 }, (_, i) => 2 * i + 3);
/** Puissance cumulée : temps moyen pour tuer sur toute la période. */
export const cumulated = (points: Point[]) =>
    Math.exp(points.reduce((s, p) => s + Math.log(p.pace), 0) / points.length);

const permutations = (list: string[]): string[][] =>
    list.length < 2
        ? [list]
        : list.flatMap((x, i) =>
              permutations(list.filter((_, j) => j !== i)).map((rest) => [
                  x,
                  ...rest,
              ]),
          );

export type Core = { items: string[]; boots: string; runes: Runes };
/** Tous les ordres d'achat, place des bottes et objets de départ. */
export function bestPath(
    patch: Patch,
    champion: string,
    core: Core,
    starters = ["1055", "1086"],
    minutes = MINUTES,
) {
    const golds = minutes.map(goldAt);
    const all = starters.flatMap((starter) =>
        permutations(core.items).flatMap((items) =>
            [0, 1, 2].map((at) => {
                const order = [...items];
                order.splice(at, 0, core.boots);
                const path: Path = { starter, order, runes: core.runes };
                const points = curve(patch, champion, path, golds);
                return { path, points, score: cumulated(points) };
            }),
        ),
    );
    return all.sort((a, b) => a.score - b.score);
}

/** Premier or où chaque évolution est acquise et le reste. */
export function thresholds(patch: Patch, champion: string, path: Path) {
    const golds = Array.from({ length: 330 }, (_, i) => 500 + 50 * i);
    const points = curve(patch, champion, path, golds);
    return Object.fromEntries(
        (["Q", "W", "E"] as const).map((key) => {
            const from =
                points.length -
                [...points].reverse().findIndex((p) => !p.evolved[key]);
            const reached = points.every((p) => p.evolved[key])
                ? points[0]
                : points[from];
            return [key, reached];
        }),
    ) as Record<"Q" | "W" | "E", Point | undefined>;
}
