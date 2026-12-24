import type { Patch } from "./data";
import { compatible, offensiveItems } from "./items";
import {
    CONDITIONS,
    RUNES,
    targets,
    type Runes,
    type STAGES,
} from "./scenarios";
import { best, prepare, type Options } from "./simulate";

export type Stage = (typeof STAGES)[number];
export type Candidate = {
    items: string[];
    boots: string;
    runes: Runes;
    gold: number;
    /** Temps pour tuer : trois cibles par condition, dans l'ordre. */
    kills: number[];
};
export const BOOTS = ["3006", "3020"];
const DEFAULT_RUNES: Runes = { keystone: "tempo", slot: "fin" };

/** Moyenne géométrique : aucune cible longue à tuer n'écrase les autres. */
export const mean = (values: number[]) =>
    Math.exp(values.reduce((s, v) => s + Math.log(v), 0) / values.length);
/** Temps moyen dans une condition (0 parfait, 1 réaliste, 2 difficile). */
export const speed = (c: Pick<Candidate, "kills">, condition: number) =>
    mean(c.kills.slice(condition * 3, condition * 3 + 3));

export function evaluate(
    patch: Patch,
    champion: string,
    stage: Pick<Stage, "level" | "items">,
    items: string[],
    boots: string,
    runes = DEFAULT_RUNES,
    conditions = CONDITIONS,
    options: Options = {},
    foeItems = stage.items,
): Candidate {
    const build = prepare({
        patch,
        champion,
        level: stage.level,
        items,
        boots,
        runes,
    });
    const foes = targets(stage.level, foeItems);
    return {
        items,
        boots,
        runes,
        gold: build.gold,
        kills: conditions.flatMap((c) =>
            foes.map((f) => best(build, f, c, options).pace),
        ),
    };
}

const allowed = (
    patch: Patch,
    items: string[],
    boots: string,
    gold: number,
) => {
    const list = [...items, boots].map((id) => patch.items[id]);
    return (
        list.reduce((sum, item) => sum + item.gold, 0) <= gold &&
        compatible(list)
    );
};

/** Toutes les combinaisons, sans exception. `part` sur `parts` pour paralléliser. */
export function exhaustive(
    patch: Patch,
    champion: string,
    stage: Stage,
    part = 0,
    parts = 1,
    pool = offensiveItems(patch),
) {
    const found: Candidate[] = [];
    let index = 0;
    const walk = (from: number, items: string[]) => {
        if (items.length === stage.items) {
            for (const boots of BOOTS)
                if (
                    index++ % parts === part &&
                    allowed(patch, items, boots, stage.gold)
                )
                    found.push(evaluate(patch, champion, stage, items, boots));
            return;
        }
        for (let i = from; i < pool.length; i++)
            walk(i + 1, [...items, pool[i]]);
    };
    walk(0, []);
    return found;
}

export const STARTERS = ["1086", "1055"];
export type Full = {
    items: string[];
    boots: string;
    /** Meilleur temps réaliste par objet de départ et par choix de runes. */
    paces: number[][];
};
export const everyBest = (f: Full) => Math.min(...f.paces.flat());
/** Un build avec toutes les runes et chaque objet de départ. */
export function withEveryRune(
    patch: Patch,
    champion: string,
    stage: Pick<Stage, "level" | "items">,
    items: string[],
    boots: string,
): Full {
    const foes = targets(stage.level, stage.items);
    const paces = STARTERS.map((starter) => {
        const build = prepare({
            patch,
            champion,
            level: stage.level,
            items: [...items, starter],
            boots,
            runes: RUNES[0],
        });
        return RUNES.map((runes) =>
            mean(
                foes.map(
                    (f) => best({ ...build, runes }, f, CONDITIONS[1]).pace,
                ),
            ),
        );
    });
    return { items, boots, paces };
}
/**
 * Tous les builds avec toutes les runes et chaque objet de départ, conditions
 * réalistes seulement. Aucune présélection.
 */
export function everyRune(
    patch: Patch,
    champion: string,
    stage: Stage,
    part = 0,
    parts = 1,
) {
    const pool = offensiveItems(patch);
    const found: Full[] = [];
    let index = 0;
    const walk = (from: number, items: string[]) => {
        if (items.length < stage.items) {
            for (let i = from; i < pool.length; i++)
                walk(i + 1, [...items, pool[i]]);
            return;
        }
        for (const boots of BOOTS) {
            if (index++ % parts !== part) continue;
            if (!allowed(patch, items, boots, stage.gold)) continue;
            found.push(withEveryRune(patch, champion, stage, items, boots));
        }
    };
    walk(0, []);
    return found;
}

/** Les meilleurs dans chaque situation, pas seulement en moyenne. */
export function keep(list: Candidate[], width: number) {
    const chosen = new Set<Candidate>();
    const take = (score: (c: Candidate) => number, count: number) =>
        [...list]
            .sort((a, b) => score(a) - score(b))
            .slice(0, count)
            .forEach((c) => chosen.add(c));
    for (let c = 0; c < list[0].kills.length / 3; c++)
        take((x) => speed(x, c), width);
    for (let i = 0; i < list[0].kills.length; i++)
        take((x) => x.kills[i], Math.ceil(width / 4));
    return [...chosen];
}

/** Recherche par étapes : on ajoute un objet à la fois aux builds gardés. */
export function beam(
    patch: Patch,
    champion: string,
    stage: Stage,
    width = 150,
) {
    const pool = offensiveItems(patch);
    let current: { items: string[]; boots: string }[] = BOOTS.map((boots) => ({
        items: [],
        boots,
    }));
    let found: Candidate[] = [];
    for (let size = 1; size <= stage.items; size++) {
        const seen = new Set<string>();
        found = [];
        for (const { items, boots } of current)
            for (const id of pool) {
                if (items.includes(id)) continue;
                const next = [...items, id].sort();
                const key = `${next}|${boots}`;
                if (seen.has(key)) continue;
                seen.add(key);
                const spare = (stage.items - size) * 2500;
                if (!allowed(patch, next, boots, stage.gold - spare)) continue;
                found.push(evaluate(patch, champion, stage, next, boots));
            }
        current = keep(found, width);
    }
    return found;
}

export const withBestRunes = (
    patch: Patch,
    champion: string,
    stage: Stage,
    c: Candidate,
) =>
    RUNES.map((runes) =>
        evaluate(patch, champion, stage, c.items, c.boots, runes),
    ).sort((a, b) => speed(a, 1) - speed(b, 1))[0];

/** Niveau et statistiques des cibles au moment où chaque objet est fini. */
const MOMENTS = [
    { level: 9, items: 1 },
    { level: 11, items: 2 },
    { level: 13, items: 3 },
    { level: 15, items: 4 },
    { level: 17, items: 5 },
];
/**
 * Le meilleur ordre d'achat, exact : on évalue chaque sous-ensemble une fois.
 * Chaque palier compte pour l'or à réunir avant l'objet suivant.
 */
export function purchaseOrder(patch: Patch, champion: string, c: Candidate) {
    const count = c.items.length;
    const cost = new Map<number, number>();
    const value = (mask: number) => {
        let v = cost.get(mask);
        if (v === undefined) {
            const items = c.items.filter((_, i) => mask & (1 << i));
            v = Math.log(
                speed(
                    evaluate(
                        patch,
                        champion,
                        MOMENTS[items.length - 1],
                        items,
                        c.boots,
                        c.runes,
                        [CONDITIONS[1]],
                    ),
                    0,
                ),
            );
            cost.set(mask, v);
        }
        return v;
    };
    let bestOrder: { order: string[]; score: number } | undefined;
    let worst = -Infinity;
    const walk = (mask: number, order: number[], score: number) => {
        if (order.length === count) {
            worst = Math.max(worst, score);
            if (!bestOrder || score < bestOrder.score)
                bestOrder = { order: order.map((i) => c.items[i]), score };
            return;
        }
        for (let i = 0; i < count; i++) {
            if (mask & (1 << i)) continue;
            const next = mask | (1 << i);
            // Le dernier palier est le même pour tous les ordres.
            const weight = order.length === count - 1 ? 0 : 1;
            walk(next, [...order, i], score + weight * value(next));
        }
    };
    walk(0, [], 0);
    return {
        order: bestOrder!.order,
        /** Temps pour tuer du pire ordre, rapporté au meilleur. */
        spread: Math.exp((worst - bestOrder!.score) / Math.max(1, count - 1)),
    };
}
