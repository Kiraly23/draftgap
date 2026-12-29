import { loadPatch } from "./data";
import { yieldToGames } from "./guard";
import { OMITTED } from "./items";
import {
    compare,
    RADAR,
    SELECTION_TRIALS,
    pressure,
    search,
    TRIALS,
    validate,
    type Loadout,
} from "./radar";
import { SITUATIONS } from "./situations";
import { withMarksmen } from "./marksmen";
import { SHORT } from "./study";

await yieldToGames();
const patch = withMarksmen(await loadPatch("16.24"));
const previous = await loadPatch("16.23");
const pct = (ratio: number) => {
    const delta = Math.round((ratio - 1) * 1000) / 10;
    return (delta > 0 ? "+" : "") + delta.toFixed(1).replace(".", ",") + " %";
};
const item = (id: string) =>
    (SHORT[id] ?? patch.items[id].nameFr) + (id in OMITTED ? " †" : "");
const order = (x: Loadout) => x.order.map(item).join(" → ");
const table = (head: string[], rows: string[][]) =>
    [head, head.map(() => "---"), ...rows]
        .map((row) => "| " + row.join(" | ") + " |")
        .join("\n");
type Result = Awaited<ReturnType<typeof search>> & {
    name: string;
    gain: ReturnType<typeof compare>;
    versusDuel: ReturnType<typeof compare>;
    patchChange?: ReturnType<typeof compare>;
    pressureRows: string[][];
};
const results: Result[] = [];
for (const [champion, { name }] of Object.entries(RADAR)) {
    const result = await search(patch, champion);
    const { winner, reference, duel } = result;
    const candidate = validate(patch, champion, winner.final);
    const base = validate(patch, champion, reference.final);
    const control = validate(patch, champion, duel.final);
    const old = previous.champions[champion]
        ? validate(previous, champion, winner.final)
        : undefined;
    const underFire = pressure(patch, champion, winner.final);
    const usual = pressure(patch, champion, reference.final);
    const share = (v: number) => (v * 100).toFixed(1).replace(".", ",") + " %";
    results.push({
        ...result,
        name,
        pressureRows: underFire.map((s, i) => [
            s.name,
            Math.round(s.hp) + " / " + Math.round(usual[i].hp),
            ...s.survival.map(
                (p, j) => share(p) + " / " + share(usual[i].survival[j]),
            ),
        ]),
        gain: compare(candidate, base),
        versusDuel: compare(candidate, control),
        patchChange: old ? compare(candidate, old) : undefined,
    });
    console.log(name, result.count, "trios examinés");
    await Bun.sleep(0);
}
// Put consistency first. An exceptional burst cannot mask a weak matchup.
const floor = (x: Result) => x.gain.ratios[x.gain.worst];
results.sort((a, b) => floor(b) - floor(a) || b.gain.overall - a.gain.overall);
const describe = (x: Loadout) => [
    item(x.final.starter),
    order(x),
    x.final.extras.map(item).join(" + ") || "—",
    x.final.runes.keystone + " / " + x.final.runes.slot,
    String(x.final.left),
];
const report = [
    "# Meta Radar · Les builds qui tiennent dans plusieurs situations",
    "Patch 16.24 · Botlane · Niveau 13 · 10 950 or au total, dont 500 au départ.",
    "Chaque champion conserve ses objets et ses runes sur 13 situations. Les écarts mesurent des dégâts par seconde simulés face à une référence du même champion. Ils ne mesurent ni le taux de victoire ni la fréquence des builds.",
    table(
        [
            "ADC",
            "Ordre retenu",
            "Écart global",
            "Pire cas",
            "Devant / 13",
            "Derrière / 13",
            "Montée 3–23 min",
            "Effet du patch",
            "Pire recul de survie",
        ],
        results.map(({ name, winner, reference, gain, patchChange }) => [
            name,
            order(winner),
            pct(gain.overall),
            pct(gain.ratios[gain.worst]),
            String(gain.ahead),
            String(gain.behind),
            pct(reference.early / winner.early),
            patchChange ? pct(patchChange.overall) : "n.d.",
            (100 * gain.survival).toFixed(1).replace(".", ",") + " pt",
        ]),
    ),
    "Les lignes sont classées par leur pire écart de DPS parmi les 13 situations, pour repérer les avantages réguliers. Le recul de survie est mesuré séparément, à pression initiale. Vérifier ce risque avant de retenir un build.",
    "Les colonnes « Devant » et « Derrière » comptent les écarts au-delà de ±2 %. Cette marge de lecture ne donne aucune garantie statistique. La colonne « Effet du patch » compare le candidat à lui-même entre 16.23 et 16.24. Un grand écart face à la référence peut donc exister depuis plusieurs patchs.",
    "## Dans quelles situations changer de build ?",
    table(
        ["Situation", ...results.map((r) => r.name)],
        SITUATIONS.map((s, i) => [
            s.name,
            ...results.map((r) => pct(r.gain.ratios[i])),
        ]),
    ),
    "## Achats et limites par champion",
    "Pour les six premiers ADC du projet, la référence et le témoin reprennent les trios populaire et de duel du rapport initial. Pour Tristana et Sivir, deux profils expérimentaux, la référence joue Yun Tal, Navori et Lame d’infini. Le témoin est un trio critique choisi pour la comparaison. Leurs données ne couvrent que le patch 16.24. Voir les [hypothèses et sources](ADC.md). Les deux repères bénéficient de la même optimisation que le candidat. Une croix † signale un effet partiellement ou entièrement omis.",
    "Les tableaux de survie comparent **candidat / référence**. Les trois colonnes font varier les dégâts reçus, toutes choses égales par ailleurs. Les points de vie excluent le bouclier. Un écart brutal peut venir d’un seuil de dégâts propre au scénario. La survie est observée à la fin du combat ou de la fenêtre simulée.",
    ...results.flatMap(
        ({
            name,
            count,
            finalists,
            winner,
            reference,
            duel,
            gain,
            versusDuel,
            pressureRows,
        }) => [
            "### " + name,
            count +
                " trios examinés, " +
                finalists +
                " alternatives affinées. Écart face au témoin sur les 13 situations " +
                pct(versusDuel.overall) +
                ".",
            table(
                [
                    "Trio",
                    "Départ",
                    "Achats",
                    "Complément final",
                    "Rune / fenêtre",
                    "Or restant",
                ],
                [
                    ["Candidat", ...describe(winner)],
                    ["Référence", ...describe(reference)],
                    ["Témoin", ...describe(duel)],
                ],
            ),
            "Meilleur cas en « " +
                SITUATIONS[gain.best].name +
                " » (" +
                pct(gain.ratios[gain.best]) +
                "). Point faible en « " +
                SITUATIONS[gain.worst].name +
                " » (" +
                pct(gain.ratios[gain.worst]) +
                ").",
            table(
                [
                    "Survie",
                    "PV",
                    "Pression −10 %",
                    "Pression initiale",
                    "Pression +10 %",
                ],
                pressureRows,
            ),
        ],
    ),
    "## Reproduire et interpréter",
    "- Lancer `bun run radar` depuis `apps/meta-radar`. Les données sont locales. Le fichier est remplacé seulement après le calcul des huit champions.",
    "- Recherche locale autour des trios de référence et témoin, avec le remplacement de zéro ou un objet offensif. Le tri essaie les deux paires de bottes et huit pages de runes, avec l’Arc de Doran et sans complément. Pour les huit meilleures alternatives, le témoin et le précédent candidat de Vayne, le calcul affine départ, composants, bottes et runes. Il reste approximatif.",
    "- Le tri minimise le temps simulé pour éliminer les cibles, extrapolé si le combat finit trop tôt. Les cumuls sont d’abord supposés achetés tôt. Le classement final date les cumuls selon l’ordre d’achat et maximise la moyenne géométrique pondérée des DPS sur " +
        SELECTION_TRIALS +
        " tirages par situation. Les tirages de contrôle sont distincts. La survie reste un indicateur séparé.",
    "- Le contrôle rejoue " +
        TRIALS +
        " tirages par situation avec les mêmes graines pour tous les builds. Les PV, résistances, occasions de tirer et précision varient de ±10 %. La rotation est fixée avant les tirages. Les dégâts sont divisés par le temps cumulé disponible, écourté uniquement quand toutes les cibles sont éliminées.",
    "- La moyenne géométrique donne le même poids à chaque famille. Les deux bursts partagent une voix, les quatre combats successifs une autre et les deux scénarios de support une autre. Les cinq situations restantes comptent chacune pour une voix.",
    "- La montée mesure la vitesse pour tuer de 3 à 23 minutes dans le scénario de progression du rapport, au meilleur ordre essayé pour le départ et les runes retenus, sans les compléments de fin. Les données économiques viennent surtout de joueurs Maître et plus.",
    "- Les tirages changent, mais le modèle et les scénarios restent ceux de la sélection. Aucun test en partie réelle. Les variations entre patchs isolent les changements modélisés sur le même inventaire et avec les mêmes cumuls.",
].join("\n\n");
await Bun.write(import.meta.dir + "/../RADAR.md", report + "\n");
