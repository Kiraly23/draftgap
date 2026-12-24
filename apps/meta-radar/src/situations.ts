import {
    holdings,
    leftover,
    LEVEL,
    optimum,
    setupOf,
    type Final,
} from "./budget";
import type { Patch } from "./data";
import { chargeAt } from "./economy";
import { compatible, offensiveItems } from "./items";
import { seeded } from "./montecarlo";
import {
    CONDITIONS,
    RUNES,
    targets,
    type Condition,
    type Target,
} from "./scenarios";
import { BOOTS } from "./search";
import { best, prepare, simulate, type Build, type Options } from "./simulate";

const [fragile, fighter, tank] = targets(LEVEL, 3);
const real = CONDITIONS[1];
export type Situation = {
    name: string;
    /** Ce qui est supposé, en clair. */
    about: string;
    condition: Condition;
    foes: Target[];
    options: Options;
};
/**
 * Situations écrites à la main. Durées, menaces et boucliers sont des
 * hypothèses : seules les règles du jeu qu'elles mettent en œuvre sont sourcées.
 */
export const SITUATIONS: Situation[] = [
    ...[2, 3].map((length) => ({
        name: `Burst ${length} s`,
        about: `cible fragile, ${length} s à portée, sans pause`,
        condition: { ...real, uptime: 1 },
        foes: [fragile],
        options: { length },
    })),
    ...[5, 8, 12, 15].map((length) => ({
        name: `Combat ${length} s`,
        about: "fragile, puis combattant, puis tank, un par un",
        condition: real,
        foes: [fragile, fighter, tank],
        options: { length },
    })),
    {
        name: "Groupe serré",
        about: "les trois cibles collées, 8 s",
        condition: { ...real, isolation: 0.5 },
        foes: [fighter, fragile, tank],
        options: { length: 8, clumped: true },
    },
    {
        name: "Frontline",
        about: "deux tanks l'un après l'autre, 12 s, à distance maximale",
        condition: { ...real, uptime: 0.85, distance: 1 },
        foes: [tank, tank],
        options: { length: 12 },
    },
    {
        name: "Assassin",
        about: "550 dégâts physiques par seconde de 0,5 à 6 s, l'assassin est la cible",
        condition: { ...real, uptime: 0.6, distance: 0.2 },
        foes: [fragile],
        options: {
            length: 6,
            threat: { physical: 550, magic: 0, from: 0.5, to: 6 },
        },
    },
    {
        name: "Cible mobile",
        about: "une attaque sur deux possible, 4 compétences sur 10 touchent, 6 s",
        condition: { ...real, uptime: 0.5, accuracy: 0.4 },
        foes: [fighter],
        options: { length: 6 },
    },
    {
        name: "Combat haché",
        about: "deux coupures de 2 s et 3,5 s, puis changement de cible, 12 s",
        condition: real,
        foes: [fighter, fragile],
        options: {
            length: 12,
            breaks: [
                [2, 4],
                [6, 9.5],
            ],
            swap: 1,
        },
    },
    {
        name: "Support engage",
        about: "combattant immobilisé 2,5 s : tout touche",
        condition: { ...real, uptime: 0.95, accuracy: 0.95, isolation: 1 },
        foes: [fighter],
        options: { length: 2.5 },
    },
    {
        name: "Support protecteur",
        about: "bouclier de 400, 300 dégâts physiques et 150 magiques par seconde, 10 s",
        condition: { ...real, uptime: 0.85 },
        foes: [fighter, tank],
        options: {
            length: 10,
            shield: 400,
            threat: { physical: 300, magic: 150, from: 1, to: 10 },
        },
    },
];

/** Temps pour tout tuer, prolongé au même rythme si l'on n'y arrive pas. */
export const score = (b: Build, s: Situation) => fight(b, s).kill;
export function fight(b: Build, s: Situation) {
    const options = { ...s.options, next: s.foes.slice(1) };
    return best(b, s.foes[0], s.condition, options, "kill");
}
const runesKey = (r: (typeof RUNES)[number]) => `${r.keystone}-${r.slot}`;

/**
 * Premier tri : tous les builds dans toutes les situations, avec l'arc de
 * Doran, sans composant, et quatre runes. On garde les `width` meilleurs.
 */
export function shortlist(
    patch: Patch,
    champion: string,
    part: number,
    parts: number,
    width = 40,
) {
    const pool = offensiveItems(patch);
    const lists = SITUATIONS.map(
        () => [] as { items: string[]; boots: string; value: number }[],
    );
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
                    const build = prepare({
                        patch,
                        champion,
                        level: LEVEL,
                        items: [...items, "1086"],
                        boots,
                        runes: RUNES[0],
                        charge: chargeAt(patch, items),
                    });
                    SITUATIONS.forEach((s, n) => {
                        const value = Math.min(
                            ...RUNES.filter((r) => r.slot === "début").map(
                                (runes) => score({ ...build, runes }, s),
                            ),
                        );
                        const list = lists[n];
                        if (
                            list.length === width &&
                            value >= list[width - 1].value
                        )
                            return;
                        list.push({ items, boots, value });
                        list.sort((a, b) => a.value - b.value);
                        list.splice(width);
                    });
                }
    return lists;
}

/** Combats au hasard : probabilité d'éliminer, survie, temps à attaquer. */
export function trials(b: Build, s: Situation, count = 400) {
    const { rotation } = fight(b, s);
    const total = {
        first: 0,
        all: 0,
        alive: 0,
        end: 0,
        attacking: 0,
        damage: 0,
        area: 0,
    };
    for (let n = 0; n < count; n++) {
        const random = seeded(1000 + n);
        const vary = (f: Target) => ({
            ...f,
            hp: f.hp * (0.9 + 0.2 * random()),
        });
        const foes = s.foes.map(vary);
        const o = simulate(b, foes[0], s.condition, rotation, {
            ...s.options,
            next: foes.slice(1),
            random,
        });
        total.first += o.kills > 0 ? 1 : 0;
        total.all += o.killed ? 1 : 0;
        total.alive += o.alive ? 1 : 0;
        total.end += o.end;
        total.attacking += o.attacking;
        total.damage += o.damage[2];
        total.area += o.area;
    }
    return Object.fromEntries(
        Object.entries(total).map(([k, v]) => [k, (v as number) / count]),
    ) as typeof total;
}

export type Winner = { situation: string; final: Final; value: number };
/** Second tri : départ, composants et runes choisis pour la situation. */
export function finalists(
    patch: Patch,
    champion: string,
    situation: Situation,
    list: { items: string[]; boots: string }[],
): Winner[] {
    return list
        .map(({ items, boots }) => {
            const final = optimum(
                patch,
                champion,
                items,
                boots,
                RUNES,
                0,
                undefined,
                (b) => score(b, situation),
            )![0];
            return { situation: situation.name, final, value: final.pace };
        })
        .sort((a, b) => a.value - b.value);
}
export const buildOf = (patch: Patch, champion: string, f: Final) =>
    prepare(setupOf(patch, champion, f));
export { holdings, runesKey };
