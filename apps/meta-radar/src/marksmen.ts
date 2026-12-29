import type { Champion, Patch, Spell } from "./data";

// Profils manuels du patch 16.24 pour le radar. Sources, approximations
// de la préparation des attaques et périmètre des rotations dans ADC.md.
const spell = (cooldown: number[], mana: number[]): Spell => ({
    cooldown: [0, ...cooldown],
    mana,
    effects: [],
    values: {},
    calcs: {},
});
const extra: Record<string, Champion> = {
    tristana: {
        hp: [640, 102],
        ad: [60, 3.4],
        armor: [30, 4],
        mr: [33, 1.1],
        mana: [300, 32],
        attackSpeed: 0.656,
        attackSpeedRatio: 0.694,
        attackSpeedGrowth: 1.5,
        range: 550,
        moveSpeed: 325,
        windup: 0.15,
        spells: {
            RapidFire: spell([20, 19, 18, 17, 16], [15, 20, 25, 30, 35]),
            ExplosiveCharge: spell(
                [16, 15.5, 15, 14.5, 14],
                [50, 55, 60, 65, 70],
            ),
        },
    },
    sivir: {
        hp: [600, 104],
        ad: [60, 2.5],
        armor: [30, 4],
        mr: [33, 1.1],
        mana: [340, 45],
        attackSpeed: 0.625,
        attackSpeedRatio: 0.625,
        attackSpeedGrowth: 1.6,
        range: 500,
        moveSpeed: 335,
        windup: 0.12,
        spells: {
            BoomerangBlade: spell([10, 9.5, 9, 8.5, 8], [55, 60, 65, 70, 75]),
            Ricochet: spell([12, 12, 12, 12, 12], [60, 60, 60, 60, 60]),
            OnTheHunt: spell([120, 100, 80], [100, 100, 100]),
        },
    },
};

export function withMarksmen(patch: Patch): Patch {
    if (patch.patch !== "16.24")
        throw new Error("Profils supplémentaires réservés au patch 16.24");
    return {
        ...patch,
        champions: { ...patch.champions, ...structuredClone(extra) },
    };
}
