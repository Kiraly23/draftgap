import { setupOf } from "./budget";
import { loadPatch } from "./data";
import { yieldToGames } from "./guard";
import { compare, equip, sample, type Loadout } from "./radar";
import { CONDITIONS } from "./scenarios";
import { prepare, type Options } from "./simulate";
import { SITUATIONS, type Situation } from "./situations";
import { SHORT, STUDY } from "./study";

await yieldToGames();
const patch = await loadPatch("16.24");
const builds = [
    { label: "Impact", loadout: equip(patch, "vayne", STUDY.vayne.popular) },
    {
        label: "Yun Tal",
        loadout: equip(patch, "vayne", ["6676", "3032", "3036"]),
    },
    {
        label: "Faux spectrale",
        loadout: equip(patch, "vayne", ["6676", "3508", "3036"]),
    },
];
const item = (id: string) => SHORT[id] ?? patch.items[id].nameFr;
const pct = (ratio: number) => {
    const n = Math.round((ratio - 1) * 1000) / 10;
    return (n > 0 ? "+" : "") + n.toFixed(1).replace(".", ",") + " %";
};
const table = (head: string[], rows: string[][]) =>
    [head, head.map(() => "---"), ...rows]
        .map((row) => "| " + row.join(" | ") + " |")
        .join("\n");

type Variation = {
    label: string;
    charge?: number;
    options?: Options;
    rotation?: string;
    tempo?: boolean;
};
const variants: Variation[] = [
    { label: "Conditions du radar" },
    { label: "Guinsoo déjà chargée", options: { stackedRageblade: true } },
    { label: "Yun Tal à moitié chargée", charge: 0.5 },
    { label: "Yun Tal sans cumul critique", charge: 0 },
    {
        label: "Sans bonus de dégâts de Dominik lié aux PV",
        options: { noGiant: true },
    },
    {
        label: "Déluge et accélération de Yun Tal indisponibles",
        options: { readyAt: 20 },
    },
    { label: "Tempo mortel pour les trois builds", tempo: true },
    { label: "Roulade seule", rotation: "Q" },
    { label: "Attaques seules, passif W actif", rotation: "" },
    {
        label: "Attaques seules, Guinsoo chargée et Tempo mortel",
        rotation: "",
        tempo: true,
        options: { stackedRageblade: true },
    },
];

function measure(
    loadout: Loadout,
    v: Variation,
    scenes: Situation[],
    seed: number,
    n: number,
) {
    const setup = setupOf(patch, "vayne", loadout.final);
    const build = prepare({
        ...setup,
        charge: {
            ...loadout.final.charge,
            yunTal: v.charge ?? loadout.final.charge.yunTal,
        },
        runes: v.tempo ? { keystone: "tempo", slot: "début" } : setup.runes,
    });
    return scenes.map((s, i) =>
        sample(
            build,
            {
                ...s,
                options: { ...s.options, ...v.options },
            },
            n,
            seed + 10000 * i,
            v.rotation,
        ),
    );
}
const rows: string[][] = [];
for (const v of variants) {
    const [base, a, b] = builds.map((x) =>
        measure(x.loadout, v, SITUATIONS, 300000, 800),
    );
    const first = compare(a, base);
    const second = compare(b, base);
    rows.push([
        v.label,
        pct(first.overall),
        first.ahead + " / 13",
        pct(first.ratios[first.worst]),
        pct(second.overall),
    ]);
    await Bun.sleep(0);
}

// Aucune de ces cibles n'intervient dans le choix du build.
const duels: Situation[] = [
    [2000, 0, 75, 50],
    [3000, 900, 130, 80],
    [4000, 1600, 200, 100],
    [5000, 2400, 300, 140],
    [6000, 3200, 400, 170],
].map(([hp, bonusHp, armor, mr]) => ({
    name: [hp, armor, mr].join(" / "),
    about: "Cible isolée",
    condition: CONDITIONS[1],
    foes: [{ name: "cible", hp, bonusHp, armor, mr }],
    options: { length: 12 },
}));
const matchups = duels.map((s) => [s.name]);
for (const v of [variants[0], variants[1], variants[7], variants[9]]) {
    const [base, crit] = builds
        .slice(0, 2)
        .map((x) => measure(x.loadout, v, duels, 600000, 1200));
    matchups.forEach((row, i) => row.push(pct(crit[i].dps / base[i].dps)));
    await Bun.sleep(0);
}
const lead: number[] = [];
for (let i = 0; i < 8; i++) {
    const [base, crit] = builds
        .slice(0, 2)
        .map((x) =>
            measure(x.loadout, variants[0], SITUATIONS, 800000 + i * 400, 400),
        );
    lead.push(compare(crit, base).overall);
    await Bun.sleep(0);
}
const report = [
    "# Vayne · Dans quels combats le critique prend-il l’avantage ?",
    "Patch 16.24, niveau 13, 10 950 or au total. Écarts de DPS simulé par rapport au trio à l’impact. Le moteur déclenche désormais la recharge du Q au tir renforcé et limite la durée du bonus. Les trois trios sont fixés avant les essais.",
    table(
        ["Variante", "Départ", "Achats", "Rune", "Or restant"],
        builds.map(({ label, loadout: l }) => [
            label,
            item(l.final.starter),
            l.order.map(item).join(" → "),
            l.final.runes.keystone + " / " + l.final.runes.slot,
            String(l.final.left),
        ]),
    ),
    "Yun Tal a " +
        Math.round(100 * builds[1].loadout.final.charge.yunTal) +
        " % de ses cumuls dans la simulation de départ. Le modèle estime cette charge à partir du moment d’achat. Les deux trios critiques partagent le Percepteur et Dominik.",
    "## Effet des hypothèses",
    table(
        [
            "Hypothèse",
            "Yun Tal",
            "Avance > 2 %",
            "Pire cas Yun Tal",
            "Faux spectrale",
        ],
        rows,
    ),
    "Chaque ligne rejoue les 13 situations du radar avec 800 tirages par situation. Les changements s’appliquent aux trois builds quand ils sont concernés. Les cumuls de Guinsoo ne préparent aucun coup fantôme. Les deux dernières lignes isolent les attaques de base et leurs effets.",
    "Sur huit autres séries de 400 tirages par situation, l’écart global de Yun Tal varie de " +
        pct(Math.min(...lead)) +
        " à " +
        pct(Math.max(...lead)) +
        ". Cette plage décrit le bruit de simulation, sans mesurer la justesse des hypothèses.",
    "## Cibles supplémentaires hors sélection",
    table(
        [
            "PV / armure / résistance magique",
            "Standard",
            "Guinsoo chargée",
            "Q seul",
            "Attaques seules, Guinsoo chargée et Tempo",
        ],
        matchups,
    ),
    "Chaque colonne compare Yun Tal au trio à l’impact. Cible isolée pendant 12 s au maximum, 1 200 tirages par case. Les PV bonus fixés pour Dominik sont respectivement 0, 900, 1 600, 2 400 et 3 200. Les PV totaux, l’armure et la résistance magique varient de ±10 % autour des valeurs affichées.",
    "## Ce qui reste à vérifier",
    "Aucun combat réel n’a servi à valider ces écarts. Le modèle simplifie notamment les annulations d’animation, la trajectoire des projectiles, le déplacement, les soins et les contrôles. Il ne chiffre pas la valeur de l’invisibilité ni la probabilité de victoire.",
    "En entraînement, comparer à niveau et or identiques les deux premières lignes du tableau sur cible peu résistante puis sur tank. Garder les mêmes runes, noter les cumuls de Yun Tal, et faire les deux départs de Guinsoo. Mesurer plusieurs combats avec les mêmes sorts et compter les tirs renforcés sur dix secondes.",
    "Reproduction locale avec `bun run vayne` dans `apps/meta-radar`. Voir les [détails du modèle](ADC.md) et le [radar](RADAR.md).",
].join("\n\n");
await Bun.write(import.meta.dir + "/../VAYNE.md", report + "\n");
