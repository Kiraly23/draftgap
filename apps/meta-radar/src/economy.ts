import economy from "../data/economie.json";
import type { Patch } from "./data";
import type { Charge } from "./scenarios";

/** Lecture entre deux points d'un tableau mesuré. */
const read = (table: number[][], x: number) => {
    const after = table.findIndex(([key]) => key >= x);
    if (after === 0) return table[0][1];
    if (after < 0) return table.at(-1)![1];
    const [[x0, y0], [x1, y1]] = [table[after - 1], table[after]];
    return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
};
/** Niveau moyen d'un ADC qui a déjà gagné cet or, et or médian par minute. */
export const levelAt = (gold: number) =>
    Math.max(1, Math.round(read(economy.niveauParOr, gold)));
export const goldAt = (minute: number) => read(economy.orParMinute, minute);
export const minuteAt = (gold: number) =>
    read(
        economy.orParMinute.map(([m, g]) => [g, m]),
        gold,
    );
/** Objets finis de la cible au même moment : hypothèse, à or voisin. */
export const foeItems = (gold: number) => Math.max(0, (gold - 1800) / 2900);

/** Dépensé en sortant de la base : objet de départ, et le reste en potions. */
export const START = 500;
/**
 * Or total gagné au palier comparé. Chaque build a donc 10 450 or à dépenser
 * après son départ, quel que soit son objet de départ.
 */
export const BUDGET = 10950;
/** Cases d'inventaire, la balise à part. */
export const SLOTS = 6;
/**
 * Minute où la quête de la voie du bas est finie : les bottes quittent alors
 * l'inventaire. Mesuré : la prime de 300 or tombe surtout de la 12e à la 14e.
 */
export const QUEST = economy.queteMinute;
export const slotsAt = (minute: number, boots: boolean) =>
    SLOTS + (boots && minute >= QUEST ? 1 : 0);

/**
 * Attaques par sbire tué. L'archive donne les sbires, pas les attaques : ces
 * trois rythmes sont des hypothèses. Yun Tal demande 125 attaques.
 */
export const RHYTHMS = { lent: 1, moyen: 1.5, rapide: 2 } as const;
export type Rhythm = keyof typeof RHYTHMS | "déjà faits" | "aucun";
export const yunTalAt = (
    bought: number,
    now: number,
    rhythm: Rhythm = "moyen",
) => {
    if (rhythm === "déjà faits") return 1;
    if (rhythm === "aucun") return 0;
    const minions =
        read(economy.sbiresParMinute, now) -
        read(economy.sbiresParMinute, bought);
    return Math.min(1, Math.max(0, (minions * RHYTHMS[rhythm]) / 125));
};
/** Part des Manamunes déjà transformées, mesurée. La Larme charge avant. */
export const muramanaAt = (
    bought: number,
    now: number,
    rhythm: Rhythm = "moyen",
) =>
    rhythm === "déjà faits"
        ? 1
        : rhythm === "aucun" || now < bought
          ? 0
          : read(economy.muramanaApresAchat, now - bought);

/**
 * Cumuls d'un build fini à cet or, si les objets à cumuls sont achetés en
 * premier : la Manamune, puis Yun Tal. C'est le cas le plus favorable.
 */
export function chargeAt(
    patch: Patch,
    items: string[],
    gold = BUDGET,
    rhythm: Rhythm = "moyen",
): Charge {
    const now = minuteAt(gold);
    let spent = START;
    const buy = (id: string) => {
        if (!items.includes(id)) return now;
        spent += patch.items[id].gold;
        return minuteAt(spent);
    };
    const muramana = muramanaAt(buy("3004"), now, rhythm);
    return { muramana, yunTal: yunTalAt(buy("3032"), now, rhythm) };
}
