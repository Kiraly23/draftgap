import { atLevel, type Patch } from "./data";

export type Target = {
    name: string;
    hp: number;
    bonusHp: number;
    armor: number;
    mr: number;
};
/**
 * Cibles du même niveau que l'attaquant. Statistiques de base prises dans la
 * moyenne des tireurs et combattants ; les objets sont des hypothèses, avec
 * `items` le nombre d'objets finis de la cible.
 */
export function targets(level: number, items: number): Target[] {
    const make = (name: string, base: number[][], bonus: number[]): Target => {
        const bonusHp = bonus[0] * items;
        return {
            name,
            bonusHp,
            hp: atLevel(base[0], level) + bonusHp,
            armor: atLevel(base[1], level) + bonus[1] * items,
            mr: atLevel(base[2], level) + bonus[2] * items,
        };
    };
    return [
        make(
            "fragile",
            [
                [620, 102],
                [25, 4.4],
                [32, 1.2],
            ],
            [40, 0, 0],
        ),
        make(
            "combattant",
            [
                [640, 108],
                [35, 4.6],
                [32, 2.05],
            ],
            [330, 15, 10],
        ),
        make(
            "tank",
            [
                [660, 112],
                [38, 5],
                [32, 2.05],
            ],
            [380, 38, 25],
        ),
    ];
}

/** Une entrée par façon de se battre, de la plus facile à la plus dure. */
export type Condition = {
    name: string;
    /** Part du temps où l'on peut attaquer. */
    uptime: number;
    /** Part des compétences à viser qui touchent. */
    accuracy: number;
    /** Part des projectiles du Q de Kai'Sa qui vont sur la cible. */
    isolation: number;
    /** Attaque chargée prête au début. */
    charged: boolean;
    /** Part du bonus de distance de l'Hexoptique. */
    distance: number;
    /** Immobilisations par seconde, utilisées seulement avec le hasard. */
    stuns?: number;
};
export const CONDITIONS: Condition[] = [
    {
        name: "parfait",
        uptime: 1,
        accuracy: 1,
        isolation: 1,
        charged: true,
        distance: 1,
    },
    {
        name: "réaliste",
        uptime: 0.75,
        accuracy: 0.65,
        isolation: 0.75,
        charged: true,
        distance: 0.8,
    },
    {
        name: "difficile",
        uptime: 0.5,
        accuracy: 0.4,
        isolation: 0.5,
        charged: false,
        distance: 0.6,
    },
];

/**
 * Paliers à budget égal : niveau, objets finis hors bottes, or total sans
 * l'objet de départ. 7400 et non 7300 : Yun Tal, Dominik et jambières doivent
 * entrer dans le palier à deux objets. Niveaux proches de la médiane mesurée
 * pour cet or (data/economie.json).
 */
export const STAGES = [
    { name: "2 objets", level: 11, items: 2, gold: 7400 },
    { name: "3 objets", level: 13, items: 3, gold: 10450 },
    { name: "5 objets", level: 16, items: 5, gold: 16600 },
];

export type Runes = {
    keystone: "tempo" | "attaque soutenue" | "conquérant" | "lames";
    slot: "début" | "fin";
};
export const RUNES: Runes[] = (
    ["tempo", "attaque soutenue", "conquérant", "lames"] as const
).flatMap((keystone) => [
    { keystone, slot: "début" as const },
    { keystone, slot: "fin" as const },
]);
export type Setup = {
    patch: Patch;
    champion: string;
    level: number;
    /** Objets finis, composants et objet de départ. */
    items: string[];
    /** Vide si les bottes sont déjà dans la liste, ou pas encore achetées. */
    boots: string;
    runes: Runes;
    /** Part des cumuls acquis avant le combat ; tous si absent. */
    charge?: Charge;
    /** Désactiver Alacrité pour reproduire les essais en mode entraînement. */
    alacrity?: boolean;
    /** Force le sens des bonus adaptatifs : pour la borne de la recherche. */
    adaptive?: "ad" | "ap";
};
export type Charge = { yunTal: number; muramana: number };
