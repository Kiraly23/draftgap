/** What the simulations of made-up players share. */
import { winrateToRating } from "@draftgap/core/src/rating/ratings";

export const DAY = 24 * 3600 * 1000;
/** Rating of one winrate point near 50 %. */
export const POINT = winrateToRating(0.51);

let seed = 1;
/** Every measure starts from the same draws, to see the same players. */
export const restart = () => void (seed = 1);
/** mulberry32: consecutive draws show no pattern, unlike a congruential one. */
export const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
};
export const normal = () =>
    Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());

export const mean = (values: number[]) =>
    values.reduce((a, b) => a + b, 0) / values.length;
/** Mean difference between two methods on the same players, at 95 %. */
export function difference(a: number[], b: number[]) {
    const gaps = a.map((x, i) => x - b[i]);
    const center = mean(gaps);
    const variance = mean(gaps.map((g) => (g - center) ** 2));
    const margin = 1.96 * Math.sqrt(variance / (gaps.length - 1));
    const sign =
        center - margin > 0 ? "pire" : center + margin < 0 ? "mieux" : "=";
    return `${center >= 0 ? "+" : ""}${center.toFixed(2)} ± ${margin.toFixed(2)} ${sign}`;
}
