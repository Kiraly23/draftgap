import type { Condition, Target } from "./scenarios";
import { CONDITIONS } from "./scenarios";
import { best, simulate, type Build } from "./simulate";

/** Générateur reproductible (mulberry32). */
export const seeded = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
};
export type Scene = {
    condition: Condition;
    armor: number;
    mr: number;
    hp: number;
    /** Durée pendant laquelle la cible reste à portée. */
    length: number;
    seed: number;
};
/**
 * Combats tirés au sort autour des conditions réalistes. Toutes les plages sont
 * des hypothèses. Les mêmes combats servent à tous les builds.
 */
export function scenes(count: number, seed = 1): Scene[] {
    const random = seeded(seed);
    const between = (a: number, b: number) => a + (b - a) * random();
    return Array.from({ length: count }, () => {
        const units = random();
        return {
            condition: {
                ...CONDITIONS[1],
                uptime: between(0.6, 1),
                accuracy: between(0.4, 0.9),
                // Une, deux ou trois cibles autour : le Q de Kai'Sa se partage.
                isolation: units < 0.6 ? 1 : units < 0.9 ? 1 / 2 : 1 / 3,
                charged: random() < 0.7,
                distance: between(0.4, 1),
                stuns: 0.08,
            },
            armor: between(0.8, 1.2),
            mr: between(0.8, 1.2),
            hp: between(0.9, 1.1),
            length: between(2, 10),
            seed: Math.floor(random() * 2 ** 31),
        };
    });
}
const TIMES = [2, 3, 5, 8];
export function fights(b: Build, target: Target, list: Scene[]) {
    // Enchaînement choisi à l'avance, pas après avoir vu les tirages.
    const { rotation } = best(b, target, CONDITIONS[1]);
    const kills = list.map((s) => {
        const foe = {
            ...target,
            hp: target.hp * s.hp,
            armor: target.armor * s.armor,
            mr: target.mr * s.mr,
        };
        return simulate(b, foe, s.condition, rotation, {
            random: seeded(s.seed),
        }).kill;
    });
    const sorted = [...kills].sort((x, y) => x - y);
    const at = (p: number) => sorted[Math.round(p * (sorted.length - 1))];
    const share = (test: (kill: number, i: number) => boolean) =>
        kills.filter(test).length / kills.length;
    return {
        kills,
        median: at(0.5),
        /** Un combat sur dix se passe mieux que « favorable », un sur dix pire. */
        good: at(0.1),
        bad: at(0.9),
        within: TIMES.map((time) => share((kill) => kill <= time)),
        beforeEscape: share((kill, i) => kill <= list[i].length),
    };
}
