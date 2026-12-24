import type { Calc, Spell, Values } from "./data";

/** Une formule du jeu, ramenée à une somme de « statistique × coefficient ». */
export const STAT = {
    flat: 0,
    baseAd: 1,
    totalAd: 2,
    bonusAd: 3,
    ap: 4,
    crit: 5,
    bonusHp: 6,
    totalHp: 7,
    mana: 8,
    lethality: 9,
} as const;
export type Linear = number[];
const SIZE = 10;

/** Noms de valeurs que le fichier ne donne que sous forme d'empreinte. */
export function hashName(name: string) {
    let hash = 0x811c9dc5;
    for (const char of name.toLowerCase())
        hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193) >>> 0;
    return `{${hash.toString(16).padStart(8, "0")}}`;
}

type Scope = {
    values: Values;
    effects?: number[][];
    calcs: Record<string, Calc>;
    level: number;
    rank: number;
    ranged: boolean;
};

function lookup(scope: Scope, name: string) {
    const key =
        name in scope.values
            ? name
            : Object.keys(scope.values).find((k) => hashName(k) === name);
    if (key === undefined) throw new Error(`Valeur inconnue : ${name}`);
    const value = scope.values[key];
    return Array.isArray(value) ? (value[scope.rank] ?? 0) : value;
}

function statIndex(stat = 0, formula = 0) {
    const table: Record<number, number[]> = {
        0: [STAT.ap, STAT.ap, STAT.ap],
        2: [STAT.totalAd, STAT.baseAd, STAT.bonusAd],
        8: [STAT.crit, STAT.crit, STAT.crit],
        12: [STAT.totalHp, STAT.totalHp, STAT.bonusHp],
        29: [STAT.lethality, STAT.lethality, STAT.lethality],
    };
    const index = table[stat]?.[formula];
    if (index === undefined)
        throw new Error(`Statistique inconnue : ${stat}/${formula}`);
    return index;
}

const unit = (index: number, value: number): Linear => {
    const line = new Array<number>(SIZE).fill(0);
    line[index] = value;
    return line;
};
const add = (a: Linear, b: Linear) => a.map((v, i) => v + b[i]);
const isFlat = (a: Linear) => a.every((v, i) => i === 0 || v === 0);
function multiply(a: Linear, b: Linear): Linear {
    if (isFlat(a)) return b.map((v) => v * a[0]);
    if (isFlat(b)) return a.map((v) => v * b[0]);
    throw new Error("Produit de deux statistiques : non linéaire");
}

function part(node: any, scope: Scope): Linear {
    const next = (child: any) => part(child, scope);
    switch (node.__type) {
        case "NumberCalculationPart":
            return unit(0, node.mNumber ?? 0);
        case "NamedDataValueCalculationPart":
            return unit(0, lookup(scope, node.mDataValue));
        case "EffectValueCalculationPart":
            return unit(
                0,
                scope.effects?.[node.mEffectIndex - 1]?.[scope.rank] ?? 0,
            );
        case "StatByCoefficientCalculationPart":
            return unit(
                statIndex(node.mStat, node.mStatFormula),
                node.mCoefficient ?? 0,
            );
        case "StatByNamedDataValueCalculationPart":
            return unit(
                statIndex(node.mStat, node.mStatFormula),
                lookup(scope, node.mDataValue),
            );
        case "AbilityResourceByCoefficientCalculationPart":
            return unit(STAT.mana, node.mCoefficient ?? 0);
        case "ByCharLevelInterpolationCalculationPart": {
            // Supposé linéaire du niveau 1 au niveau 18.
            const start = node.mStartValue ?? 0;
            const share = Math.min(17, scope.level - 1) / 17;
            return unit(0, start + ((node.mEndValue ?? 0) - start) * share);
        }
        case "ByCharLevelBreakpointsCalculationPart": {
            let value = node.mLevel1Value ?? 0;
            for (const step of node.mBreakpoints ?? []) {
                if (scope.level < step.mLevel) continue;
                value += step.mAdditionalBonusAtThisLevel ?? 0;
                value +=
                    (step.mBonusPerLevelAtAndAfter ?? 0) *
                    (scope.level - step.mLevel + 1);
            }
            return unit(0, value);
        }
        case "SumOfSubPartsCalculationPart":
            return node.mSubparts.map(next).reduce(add);
        case "ProductOfSubPartsCalculationPart":
            return multiply(next(node.mPart1), next(node.mPart2));
        default:
            throw new Error(`Formule non prise en charge : ${node.__type}`);
    }
}

export function compile(
    source: Pick<Spell, "values" | "calcs"> & { effects?: number[][] },
    name: string,
    level: number,
    rank = 0,
    ranged = true,
): Linear {
    const scope: Scope = {
        values: source.values,
        effects: source.effects,
        calcs: source.calcs,
        level,
        rank,
        ranged,
    };
    const run = (key: string): Linear => {
        const calc = source.calcs[key];
        if (!calc) throw new Error(`Formule absente : ${key}`);
        let line = calc.mModifiedGameCalculation
            ? run(calc.mModifiedGameCalculation)
            : calc.mFormulaParts.map((p: any) => part(p, scope)).reduce(add);
        if (calc.mMultiplier)
            line = multiply(line, part(calc.mMultiplier, scope));
        if (ranged && calc.mRangedMultiplier)
            line = multiply(line, part(calc.mRangedMultiplier, scope));
        return line;
    };
    return run(name);
}
