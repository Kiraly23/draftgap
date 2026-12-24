import type { Patch } from "./data";
import { CONDITIONS, targets, type Runes } from "./scenarios";
import { best, prepare, type Options } from "./simulate";

type Stage = { level: number; items: number };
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
    stage: Stage,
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

/** Arc et lame de Doran. */
export const STARTERS = ["1086", "1055"];
