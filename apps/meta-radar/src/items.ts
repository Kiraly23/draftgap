import type { Item, Patch } from "./data";

/** Passifs calculés par le moteur, avec ce que le calcul suppose. */
export const MODELLED: Record<string, string> = {
    "2501": "AD tirée des PV bonus ; bonus à faible vie ignoré",
    "2503": "brûlure et +4 % d'AP sur une cible",
    "2510": "attaque renforcée et second effet à l'impact",
    "2520": "dégâts bruts après une compétence",
    "2523": "bonus selon la distance",
    "3004": "chargée selon la minute d'achat",
    "3031": "",
    "3032": "critique selon les attaques déjà faites, vitesse d'attaque temporaire",
    "3036": "bonus selon les PV bonus de la cible",
    "3071": "réduction d'armure",
    "3078": "attaque renforcée",
    "3087": "attaque chargée, cible seule",
    "3089": "",
    "3091": "",
    "3094": "attaque chargée",
    "3095": "attaque chargée",
    "3100": "attaque renforcée",
    "3115": "",
    "3124": "vitesse et effet fantôme",
    "3146": "actif lancé au début",
    "3153": "",
    "3161": "bonus de dégâts des compétences",
    "3181": "cinquième attaque",
    "3302": "pénétration cumulée",
    "3508": "attaque renforcée ; mana non rendu",
    "4633": "bonus croissant et AP tirée des PV bonus",
    "4645": "bonus sous 40 % des PV",
    "6653": "brûlure et bonus croissant",
    "6655": "charges sur une cible seule",
    "6672": "",
    "6675": "",
    "6676": "exécution",
    "6692": "",
    "6699": "attaque chargée",
    "8010": "réduction de résistance magique",
};
/** Passifs qui ajoutent des dégâts et ne sont pas calculés : score minoré. */
export const OMITTED: Record<string, string> = {
    "2512": "trois attaques critiques après l'ultime",
    "2522": "dégâts et recharge pendant l'actif",
    "3073": "vitesse d'attaque après l'ultime",
    "3074": "actif et dégâts de zone",
    "3085": "deux cibles de plus : comptées seulement quand plusieurs adversaires sont proches",
    "3118": "zone au sol après l'ultime",
    "3152": "actif",
    "3179": "première attaque hors de vue",
    "3748": "attaque renforcée et zone",
    "4005": "dégâts reçus en plus après une immobilisation",
    "4646": "décharge après 25 % des PV",
    "6610": "première attaque critique",
    "6631": "actif et zone",
    "6657": "statistiques gagnées avec le temps",
    "6697": "AD après une élimination",
    "6698": "actif et zone",
    "3504": "demande un soin ou un bouclier",
    "6616": "demande un soin ou un bouclier",
    "3003": "AP tirée du mana et évolution",
    "6620": "demande un soin ou un bouclier",
    "6621": "AP tirée de la régénération de mana",
};
const OFFENSIVE = [
    "mFlatPhysicalDamageMod",
    "mFlatMagicDamageMod",
    "mPercentAttackSpeedMod",
    "mFlatCritChanceMod",
    "mPercentArmorPenetrationMod",
    "mPercentMagicPenetrationMod",
    "mFlatMagicPenetrationMod",
    "PhysicalLethality",
];

/** Tous les objets offensifs finis, sans regarder leur popularité. */
export const offensiveItems = (patch: Patch) =>
    Object.entries(patch.items)
        .filter(
            ([, item]) =>
                !item.boots &&
                !item.part &&
                OFFENSIVE.some((s) => item.stats[s]),
        )
        .map(([id]) => id);

export function compatible(items: Item[]) {
    const seen = new Set<string>();
    for (const item of items)
        for (const group of item.groups) {
            if (seen.has(group)) return false;
            seen.add(group);
        }
    return true;
}
