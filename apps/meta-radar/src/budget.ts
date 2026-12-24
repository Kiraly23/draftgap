import type { Patch } from "./data";
import { compatible } from "./items";
import { CONDITIONS, RUNES, targets, type Runes } from "./scenarios";
import { mean, STARTERS, type Full } from "./search";
import { best, prepare } from "./simulate";

const USEFUL = [
    "mFlatPhysicalDamageMod",
    "mPercentAttackSpeedMod",
    "mFlatCritChanceMod",
    "mFlatMagicDamageMod",
    "mPercentArmorPenetrationMod",
    "mPercentMagicPenetrationMod",
    "PhysicalLethality",
];
export const components = (patch: Patch) =>
    Object.entries(patch.items)
        .filter(
            ([id, item]) =>
                item.part === "composant" &&
                !item.boots &&
                (id === "3057" || USEFUL.some((s) => item.stats[s])),
        )
        .map(([id]) => id);
export const price = (patch: Patch, items: string[]) =>
    items.reduce((sum, id) => sum + patch.items[id].gold, 0);

export type Final = {
    items: string[];
    boots: string;
    starter: string;
    /** Composant acheté avec l'or restant, ou rien. */
    extra: string;
    left: number;
    runes: Runes;
    pace: number;
    /** Sans le composant en plus. */
    bare: number;
};
/** Or total du palier à trois objets : objet de départ, bottes, trois objets. */
export const BUDGET = 10850;
export const LEVEL = 13;

/**
 * Chaque build au même or total : ce qui reste achète le meilleur composant.
 * Trois objets, bottes et objet de départ laissent une seule case.
 */
export function equalBudget(
    patch: Patch,
    champion: string,
    list: Full[],
    budget = BUDGET,
) {
    const parts = components(patch);
    const foes = targets(LEVEL, 3);
    return list
        .map((full) => {
            let top: Final | undefined;
            for (const [s, starter] of STARTERS.entries()) {
                const r = full.paces[s].indexOf(Math.min(...full.paces[s]));
                const left =
                    budget - price(patch, [...full.items, full.boots, starter]);
                if (left < 0) continue;
                for (const extra of ["", ...parts]) {
                    if (extra && patch.items[extra].gold > left) continue;
                    const items = [
                        ...full.items,
                        starter,
                        ...(extra ? [extra] : []),
                    ];
                    const all = [...items, full.boots];
                    if (!compatible(all.map((id) => patch.items[id]))) continue;
                    const build = prepare({
                        patch,
                        champion,
                        level: LEVEL,
                        items,
                        boots: full.boots,
                        runes: RUNES[r],
                    });
                    const pace = mean(
                        foes.map((f) => best(build, f, CONDITIONS[1]).pace),
                    );
                    if (!top || pace < top.pace)
                        top = {
                            items: full.items,
                            boots: full.boots,
                            starter,
                            extra,
                            left: left - (extra ? patch.items[extra].gold : 0),
                            runes: RUNES[r],
                            pace,
                            bare: full.paces[s][r],
                        };
                }
            }
            return top!;
        })
        .sort((a, b) => a.pace - b.pace);
}
export const holdings = (f: Final) => [
    ...f.items,
    f.starter,
    ...(f.extra ? [f.extra] : []),
];
