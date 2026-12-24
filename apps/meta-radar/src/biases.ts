import { LEVEL, setupOf, type Final } from "./budget";
import type { Patch } from "./data";
import { CONDITIONS, targets, type Condition } from "./scenarios";
import { mean } from "./search";
import { best, prepare, type Options } from "./simulate";

/** Une hypothèse qui peut expliquer une victoire, et sa version contraire. */
export type Factor = {
    name: string;
    condition?: Partial<Condition>;
    options?: Options;
    charge?: "vide" | "pleine";
};
export const FACTORS: Factor[] = [
    { name: "Yun Tal et Muramana à zéro", charge: "vide" },
    { name: "Dominik sans bonus de PV", options: { noGiant: true } },
    {
        name: "Cible mobile",
        condition: { uptime: 0.5, accuracy: 0.4, distance: 0.6 },
    },
    { name: "Combat de 3 s", options: { length: 3 } },
    {
        name: "Dégâts reçus",
        options: { threat: { physical: 400, magic: 100, from: 1, to: 15 } },
    },
];
const foes = targets(LEVEL, 3);
export function time(
    patch: Patch,
    champion: string,
    f: Final,
    factors: Factor[],
) {
    const setup = setupOf(patch, champion, f);
    const kind = factors.find((x) => x.charge)?.charge;
    const build = prepare({
        ...setup,
        charge:
            kind === "vide"
                ? { yunTal: 0, muramana: 0 }
                : kind === "pleine"
                  ? { yunTal: 1, muramana: 1 }
                  : setup.charge,
    });
    const condition = Object.assign(
        { ...CONDITIONS[1] },
        ...factors.map((x) => x.condition ?? {}),
    ) as Condition;
    const options = Object.assign(
        {},
        ...factors.map((x) => x.options ?? {}),
    ) as Options;
    return mean(
        foes.map((foe) => best(build, foe, condition, options, "kill").kill),
    );
}
/** Avance de `a` sur `b`, en logarithme : les effets s'y additionnent. */
export const lead = (
    patch: Patch,
    champion: string,
    a: Final,
    b: Final,
    factors: Factor[] = [],
) =>
    Math.log(
        time(patch, champion, b, factors) / time(patch, champion, a, factors),
    );

/**
 * Plan complet : toutes les combinaisons des hypothèses. L'effet d'une
 * hypothèse est son effet moyen quand les autres varient ; l'interaction de
 * deux est ce que leur somme n'explique pas.
 */
export function factorial(
    patch: Patch,
    champion: string,
    a: Final,
    b: Final,
    factors = FACTORS,
) {
    const count = 1 << factors.length;
    const leads = Array.from({ length: count }, (_, mask) =>
        lead(
            patch,
            champion,
            a,
            b,
            factors.filter((_, i) => mask & (1 << i)),
        ),
    );
    const sign = (mask: number, i: number) => (mask & (1 << i) ? 1 : -1);
    const contrast = (weight: (mask: number) => number) =>
        leads.reduce((s, x, mask) => s + weight(mask) * x, 0) / (count / 2);
    return {
        leads,
        base: leads[0],
        /** Chaque hypothèse changée seule. */
        alone: factors.map((_, i) => leads[1 << i] - leads[0]),
        average: factors.map((_, i) => contrast((m) => sign(m, i))),
        pairs: factors.flatMap((_, i) =>
            factors.slice(i + 1).map((_, k) => ({
                i,
                j: i + 1 + k,
                value: contrast((m) => sign(m, i) * sign(m, i + 1 + k)),
            })),
        ),
        /** Plus petit nombre d'hypothèses qui renverse le classement. */
        flips: leads
            .map((x, mask) => ({
                x,
                names: factors
                    .filter((_, i) => mask & (1 << i))
                    .map((f) => f.name),
            }))
            .filter((s) => s.x < 0)
            .sort((p, q) => p.names.length - q.names.length || p.x - q.x),
    };
}
