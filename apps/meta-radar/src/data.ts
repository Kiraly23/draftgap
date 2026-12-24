export type Values = Record<string, number | number[]>;
export type Calc = Record<string, any>;
export type Spell = {
    cooldown?: number[];
    mana?: number[];
    cast?: number;
    effects: number[][];
    values: Values;
    calcs: Record<string, Calc>;
};
export type Champion = {
    hp: number[];
    ad: number[];
    armor: number[];
    mr: number[];
    mana: number[];
    attackSpeed: number;
    attackSpeedRatio: number;
    attackSpeedGrowth: number;
    range: number;
    moveSpeed: number;
    windup: number;
    spells: Record<string, Spell>;
};
export type Item = {
    name: string;
    nameFr: string;
    gold: number;
    boots: boolean;
    /** Absent pour un objet fini. */
    part?: "départ" | "composant";
    from: string[];
    stats: Record<string, number>;
    groups: string[];
    values: Record<string, number>;
    calcs: Record<string, Calc>;
};
export type Patch = {
    patch: string;
    champions: Record<string, Champion>;
    items: Record<string, Item>;
};

export const loadPatch = async (patch: string): Promise<Patch> =>
    Bun.file(`${import.meta.dir}/../data/${patch}.json`).json();

/** Gain cumulé d'une statistique par niveau : progression du jeu, pas linéaire. */
export const growth = (perLevel: number, level: number) =>
    perLevel * (level - 1) * (0.7025 + 0.0175 * (level - 1));
export const atLevel = ([base, perLevel]: number[], level: number) =>
    base + growth(perLevel, level);
