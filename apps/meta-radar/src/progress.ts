import type { Patch } from "./data";
import {
    foeItems,
    goldAt,
    levelAt,
    minuteAt,
    muramanaAt,
    slotsAt,
    START,
    yunTalAt,
    type Rhythm,
} from "./economy";
import { compatible } from "./items";
import { CONDITIONS, targets, type Charge, type Runes } from "./scenarios";
import { best, prepare } from "./simulate";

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

export type Path = {
    starter: string;
    order: string[];
    runes: Runes;
    /**
     * Composants hors du chemin, achetés juste avant l'objet `at`. Ils servent
     * plus tard s'ils entrent dans un objet, sinon ils sont revendus.
     */
    detour?: { at: number; items: string[] };
};
type Evolved = { Q: boolean; W: boolean; E: boolean };
export type Point = {
    minute: number;
    gold: number;
    level: number;
    items: string[];
    /** Or non dépensé. */
    left: number;
    /** Perdu à la revente depuis le début. */
    lost: number;
    charge: Charge;
    /** Temps moyen pour tuer les trois cibles, conditions réalistes. */
    pace: number;
    evolved: Evolved;
};
/** Part du prix rendue à la revente. */
export const REFUND = { component: 0.7, starter: 0.4 };
const cache = new WeakMap<Patch, Map<string, [number, Evolved]>>();

function power(
    patch: Patch,
    champion: string,
    items: string[],
    gold: number,
    level: number,
    runes: Runes,
    charge: Charge,
) {
    let known = cache.get(patch);
    if (!known) cache.set(patch, (known = new Map()));
    const foe = foeItems(gold);
    // Sans l'objet, sa charge ne change rien ; au centième près sinon.
    const yunTal = items.includes("3032")
        ? Math.round(charge.yunTal * 100) / 100
        : 0;
    const muramana = items.includes("3004")
        ? Math.round(charge.muramana * 100) / 100
        : 0;
    const key = [
        champion,
        runes.keystone,
        runes.slot,
        level,
        foe.toFixed(3),
        yunTal,
        muramana,
        ...[...items].sort(),
    ].join();
    let value = known.get(key);
    if (!value) {
        const b = prepare({
            patch,
            champion,
            level,
            items,
            boots: "",
            runes,
            charge: { yunTal, muramana },
        });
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
 * objets les composants du suivant qui aident le plus tout de suite. L'objet de
 * départ et les composants d'un détour sont revendus quand la place manque.
 * Yun Tal et la Manamune se chargent à partir de leur achat.
 */
export function curve(
    patch: Patch,
    champion: string,
    path: Path,
    golds: number[],
    rhythm: Rhythm = "moyen",
): Point[] {
    let spent = START;
    let lost = 0;
    let starter = path.starter ? [path.starter] : [];
    let extras: string[] = [];
    let wanted = [...(path.detour?.items ?? [])];
    const done: string[] = [];
    const bought: Record<string, number> = {};
    let next = 0;
    let node = path.order[0] ? tree(patch, path.order[0]) : undefined;
    const chargeNow = (gold: number): Charge => {
        const now = minuteAt(gold);
        return {
            yunTal:
                "3032" in bought ? yunTalAt(bought["3032"], now, rhythm) : 0,
            muramana:
                "3004" in bought ? muramanaAt(bought["3004"], now, rhythm) : 0,
        };
    };
    return golds.map((gold) => {
        const level = levelAt(gold);
        const slots = () =>
            slotsAt(
                minuteAt(gold),
                done.some((id) => patch.items[id].boots),
            );
        const measure = (items: string[]) =>
            power(
                patch,
                champion,
                items,
                gold,
                level,
                path.runes,
                chargeNow(gold),
            );
        const carried = (main: string[]) => [...starter, ...extras, ...main];
        const sell = (id: string, isStarter: boolean) => {
            const price = patch.items[id].gold;
            const back =
                price * (isStarter ? REFUND.starter : REFUND.component);
            spent -= back;
            lost += price - back;
            if (isStarter) starter = [];
            else extras.splice(extras.indexOf(id), 1);
        };
        /** Un composant de détour qui entre dans l'objet en cours sert enfin. */
        const absorb = () => {
            if (!node) return;
            for (const part of buyable(node).slice(1)) {
                const at = extras.indexOf(part.id);
                if (at < 0 || part.owned) continue;
                part.owned = true;
                extras.splice(at, 1);
            }
        };
        while (node) {
            const cash = gold - spent;
            if (wanted.length && path.detour!.at <= next) {
                const [id] = wanted;
                const main = held(node);
                if (carried([...done, ...main]).length < slots()) {
                    if (patch.items[id].gold > cash) break;
                    spent += patch.items[id].gold;
                    extras.push(id);
                    wanted = wanted.slice(1);
                    continue;
                }
                // Pas de place : le détour est abandonné.
                wanted = [];
            }
            absorb();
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
            // Des bottes tout juste finies libèrent leur case après la quête.
            const room = (option: Node) =>
                option === node && patch.items[option.id].boots
                    ? slotsAt(minuteAt(gold), true)
                    : slots();
            const usable = states.filter(
                (s) =>
                    // Un composant attend plutôt que de chasser l'objet de départ.
                    s.items.length +
                        (s.option === node
                            ? 0
                            : starter.length + extras.length) <=
                        room(s.option) &&
                    compatible(s.items.map((id) => patch.items[id])),
            );
            if (!usable.length) break;
            // L'objet fini d'abord ; sinon le composant le plus utile.
            const whole = usable.find((s) => s.option === node);
            const chosen =
                whole ??
                usable
                    .map((s) => ({
                        ...s,
                        pace: measure(carried(s.items))[0],
                    }))
                    .reduce((a, b) => (b.pace < a.pace ? b : a));
            const limit = room(chosen.option);
            spent += missing(patch, chosen.option);
            chosen.option.owned = true;
            while (carried(chosen.items).length > limit) {
                // On garde ce qui aide le plus.
                const sales = [
                    ...extras.map((id) => ({ id, isStarter: false })),
                    ...starter.map((id) => ({ id, isStarter: true })),
                ].map((sale) => {
                    const rest = carried(chosen.items);
                    rest.splice(rest.indexOf(sale.id), 1);
                    return { ...sale, pace: measure(rest)[0] };
                });
                const sale = sales.reduce((a, b) => (b.pace < a.pace ? b : a));
                sell(sale.id, sale.isStarter);
            }
            if (whole) {
                bought[node.id] = minuteAt(spent);
                done.push(node.id);
                next++;
                node = path.order[next]
                    ? tree(patch, path.order[next])
                    : undefined;
                absorb();
                // Un composant qui ne tient plus aucune évolution est revendu.
                for (const id of [...extras]) {
                    const all = carried(done);
                    const rest = [...all];
                    rest.splice(rest.indexOf(id), 1);
                    const [now, then] = [measure(all)[1], measure(rest)[1]];
                    if (
                        (["Q", "W", "E"] as const).every(
                            (k) => now[k] === then[k],
                        )
                    )
                        sell(id, false);
                }
            }
        }
        const items = carried([...done, ...(node ? held(node) : [])]);
        const [pace, evolved] = measure(items);
        return {
            minute: minuteAt(gold),
            gold,
            level,
            items,
            left: gold - spent,
            lost,
            charge: chargeNow(gold),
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
/** Ordres d'achat, place des bottes et objet de départ. */
export const paths = (core: Core, starters = ["1055", "1086"]): Path[] =>
    starters.flatMap((starter) =>
        permutations(core.items).flatMap((items) =>
            [0, 1, 2].map((at) => {
                const order = [...items];
                order.splice(at, 0, core.boots);
                return { starter, order, runes: core.runes };
            }),
        ),
    );
export function bestPath(
    patch: Patch,
    champion: string,
    core: Core,
    starters = ["1055", "1086"],
    minutes = MINUTES,
    rhythm: Rhythm = "moyen",
) {
    const golds = minutes.map(goldAt);
    return paths(core, starters)
        .map((path) => {
            const points = curve(patch, champion, path, golds, rhythm);
            return { path, points, score: cumulated(points) };
        })
        .sort((a, b) => a.score - b.score);
}

/** Premier point où chaque évolution est acquise et le reste. */
export const reached = (points: Point[]) =>
    Object.fromEntries(
        (["Q", "W", "E"] as const).map((key) => {
            const lastWithout = points.findLastIndex((p) => !p.evolved[key]);
            return [key, points[lastWithout + 1]];
        }),
    ) as Record<"Q" | "W" | "E", Point | undefined>;
export function thresholds(
    patch: Patch,
    champion: string,
    path: Path,
    rhythm: Rhythm = "moyen",
) {
    const golds = Array.from({ length: 330 }, (_, i) => 500 + 50 * i);
    return reached(curve(patch, champion, path, golds, rhythm));
}

/** Détours essayés pour Kai'Sa : vitesse d'attaque ou dégâts, à bas prix. */
export const DETOURS = [
    ["1042"],
    ["1042", "1042"],
    ["1043"],
    ["1036"],
    ["1036", "1036"],
    ["1037"],
    ["1042", "1036"],
];
/** Chemins d'un build pour Kai'Sa, détours compris, avec leurs évolutions. */
export function evolutionPaths(patch: Patch, core: Core, starters?: string[]) {
    const golds = Array.from({ length: 53 }, (_, i) => 500 + 250 * i);
    const marks = MINUTES.map(goldAt);
    return paths(core, starters).flatMap((path) =>
        [
            undefined,
            ...DETOURS.flatMap((items) =>
                path.order.map((_, at) => ({ at, items })),
            ),
        ].map((detour) => {
            const full = { ...path, detour };
            const points = curve(patch, "kaisa", full, golds);
            const at = reached(points);
            return {
                path: full,
                Q: at.Q?.gold ?? Infinity,
                E: at.E?.gold ?? Infinity,
                lost: points.at(-1)!.lost,
                score: cumulated(curve(patch, "kaisa", full, marks)),
            };
        }),
    );
}

/**
 * Seuil estimé avec le départ indiqué conservé, sans imposer de build final.
 * À nombre de cases égal, on garde les achats non dominés en or, AD et vitesse
 * d'attaque. Les effets conditionnels ne sont vérifiés que sur les finalistes.
 */
export function cheapestEvolution(
    patch: Patch,
    goal: { ad: boolean; speed: boolean },
    starter: string,
) {
    const at = (items: string[], level: number) =>
        prepare({
            patch,
            champion: "kaisa",
            level,
            items,
            boots: "",
            runes: { keystone: "tempo", slot: "fin" },
            charge: { yunTal: 0, muramana: 0 },
            adaptive: "ad",
        });
    const empty = at([], 9);
    const gains = Object.entries(patch.items)
        .filter(([, item]) => item.gold > 0 && item.part !== "départ")
        .map(([id, item]) => {
            const b = at([id], 9);
            return {
                id,
                gold: item.gold,
                ad: goal.ad ? b.bonusAd - empty.bonusAd : 0,
                as: goal.speed ? b.bonusAs - empty.bonusAs : 0,
                // Un composant simple peut être acheté plusieurs fois.
                many: item.part === "composant" && !item.groups.length && !item.boots,
            };
        })
        .filter((g) => g.ad > 0 || g.as > 0);
    type State = { items: string[]; gold: number; ad: number; as: number };
    const first = at([starter], 9);
    const slots = slotsAt(0, false);
    const LIMIT = 9000;
    const layers: State[][] = Array.from({ length: slots + 1 }, () => []);
    layers[1] = [
        {
            items: [starter],
            gold: 0,
            ad: goal.ad ? first.bonusAd - empty.bonusAd : 0,
            as: goal.speed ? first.bonusAs - empty.bonusAs : 0,
        },
    ];
    const prune = (list: State[]) => {
        list.sort((a, b) => a.gold - b.gold || b.ad - a.ad || b.as - a.as);
        const kept: State[] = [];
        for (const s of list)
            if (!kept.some((k) => k.ad >= s.ad - 1e-9 && k.as >= s.as - 1e-9))
                kept.push(s);
        return kept;
    };
    for (const g of gains)
        for (let times = 0; times < (g.many ? slots : 1); times++)
            // Toute combinaison part de la case occupée par l'objet initial.
            for (let size = slots; size >= 2; size--) {
                const grown = layers[size - 1]
                    .filter(
                        (s) =>
                            s.gold + g.gold <= LIMIT &&
                            compatible(
                                [...s.items, g.id].map((x) => patch.items[x]),
                            ),
                    )
                    .map((s) => ({
                        items: [...s.items, g.id],
                        gold: s.gold + g.gold,
                        ad: s.ad + g.ad,
                        as: s.as + g.as,
                    }));
                if (grown.length)
                    layers[size] = prune([...layers[size], ...grown]);
            }
    const all = layers.flat().sort((a, b) => a.gold - b.gold);
    let checked = 0;
    let lastLevel = 0;
    for (let gold = START; gold < 12000; gold += 25) {
        const level = levelAt(gold);
        // À niveau constant, seuls les achats devenus abordables sont nouveaux.
        if (level !== lastLevel) checked = 0;
        lastLevel = level;
        while (checked < all.length && START + all[checked].gold <= gold) {
            const s = all[checked++];
            const { evolved } = at(s.items, level);
            if ((!goal.ad || evolved.Q) && (!goal.speed || evolved.E))
                return { items: s.items, gold, level };
        }
    }
}
