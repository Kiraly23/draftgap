/** Écrit RAPPORT.md à partir des recherches déjà faites par run.ts. */
import { loadPatch, type Patch } from "./data";
import { OMITTED } from "./items";
import { CONDITIONS, STAGES, targets } from "./scenarios";
import {
    evaluate,
    purchaseOrder,
    speed,
    withBestRunes,
    type Candidate,
} from "./search";
import { best, prepare, type Options } from "./simulate";

const NOW = "16.24";
const BEFORE = "16.23";
const now = await loadPatch(NOW);
const before = await loadPatch(BEFORE);
/** Builds les plus joués, relevés sur OP.GG le 24 décembre 2026 : ils servent
 *  de repère, jamais à la recherche. */
const POPULAR: Record<string, string[]> = {
    kaisa: ["6672", "3124", "3302"],
    kogmaw: ["3124", "6675", "3302"],
};
const NAMES: Record<string, string> = { kaisa: "Kai'Sa", kogmaw: "Kog'Maw" };
const stage = STAGES[1];
const out: string[] = [];
const say = (...lines: string[]) => out.push(...lines);
const label = (c: Pick<Candidate, "items" | "boots">, patch: Patch = now) =>
    [...c.items, c.boots]
        .map((id) => patch.items[id].nameFr + (id in OMITTED ? " *" : ""))
        .join(" + ");
const pct = (x: number) => `${Math.round(100 * x)} %`;
const read = async (name: string): Promise<Candidate[]> =>
    Bun.file(`${import.meta.dir}/../out/${name}.json`).json();

/** Part de la meilleure vitesse connue dans la situation la plus défavorable. */
const table = (head: string[], rows: string[][]) =>
    say(
        `| ${head.join(" | ")} |`,
        `|${head.map(() => "---").join("|")}|`,
        ...rows.map((r) => `| ${r.join(" | ")} |`),
        "",
    );

say(
    "# Prototype du moteur mécanique : Kai'Sa et Kog'Maw",
    "",
    `Patch ${NOW}, niveau ${stage.level}, ${stage.items} objets et bottes, ${stage.gold} or au plus. Fichier produit par \`bun run report\`.`,
    "",
    "**Ce que mesurent les chiffres** : la vitesse pour tuer une cible seule, en dégâts simulés. Ce n'est ni un winrate, ni une prédiction de winrate. Portée, mobilité et survie du tireur ne sont pas notées.",
    "",
    "Les objets marqués * ont un effet de dégâts non calculé : leur note est un minimum.",
    "",
);

for (const champion of Object.keys(POPULAR)) {
    const all = (
        await Promise.all(
            [0, 1, 2].map((i) => read(`tout-${NOW}-${champion}-3-${i}`)),
        )
    ).flat();
    const fastest = CONDITIONS.flatMap((_, c) =>
        [0, 1, 2].map((t) => Math.min(...all.map((x) => x.kills[c * 3 + t]))),
    );
    const ratio = (c: Candidate, i: number) => fastest[i] / c.kills[i];
    const floor = (c: Candidate, from = 3) =>
        Math.min(...c.kills.map((_, i) => (i < from ? Infinity : ratio(c, i))));
    const top = (condition: number) =>
        [...all].sort((a, b) => speed(a, condition) - speed(b, condition));
    const realistic = top(1);
    const lead = speed(realistic[0], 1);
    const popular = evaluate(now, champion, stage, POPULAR[champion], "3006");
    const rank =
        realistic.findIndex((c) => speed(c, 1) >= speed(popular, 1)) + 1;

    say(`## ${NAMES[champion]}`, "");
    say(
        `${all.length.toLocaleString("fr-FR")} builds essayés, sans regarder leur popularité. Le build le plus joué est ${rank}e, à ${pct(lead / speed(popular, 1))} de la vitesse du premier.`,
        "",
        "### Meilleurs builds en conditions réalistes",
        "",
    );
    const row = (c: Candidate) => [
        label(c),
        String(c.gold),
        pct(lead / speed(c, 1)),
        ...[3, 4, 5].map((i) => c.kills[i].toFixed(1)),
        pct(floor(c)),
    ];
    table(
        [
            "Build",
            "Or",
            "Vitesse",
            "Fragile (s)",
            "Combattant (s)",
            "Tank (s)",
            "Pire cas",
        ],
        [...realistic.slice(0, 8), popular].map(row),
    );
    say(
        "La dernière ligne est le build le plus joué. « Pire cas » : part de la meilleure vitesse connue dans la moins bonne des six situations réalistes ou difficiles.",
        "",
    );

    const perfect = top(0);
    const illusions = perfect
        .slice(0, 100)
        .map((c) => ({
            c,
            perfect: speed(perfect[0], 0) / speed(c, 0),
            hard: speed(quickestWhenHard(all), 2) / speed(c, 2),
        }))
        .sort((a, b) => b.perfect - b.hard - (a.perfect - a.hard))
        .slice(0, 3);
    say("### Bons surtout en conditions parfaites", "");
    table(
        ["Build", "Parfait", "Difficile"],
        illusions.map((x) => [label(x.c), pct(x.perfect), pct(x.hard)]),
    );

    // Chacun avec ses meilleures runes, pour une comparaison juste.
    const finalist = realistic
        .slice(0, 40)
        .map((c) => withBestRunes(now, champion, stage, c))
        .sort((a, b) => speed(a, 1) - speed(b, 1))[0];
    const rival = withBestRunes(now, champion, stage, popular);
    const compare = (options: Options) => {
        const time = (c: Candidate) =>
            speed(
                evaluate(
                    now,
                    champion,
                    stage,
                    c.items,
                    c.boots,
                    c.runes,
                    CONDITIONS,
                    options,
                ),
                1,
            );
        return time(rival) / time(finalist) - 1;
    };
    const signed = (x: number) =>
        `${x >= 0 ? "+" : "−"}${Math.abs(Math.round(100 * x))} %`;
    say(
        "### Le résultat dépend-il d'une hypothèse ?",
        "",
        `Avance de **${label(finalist)}** (${finalist.runes.keystone}) sur le build le plus joué (${rival.runes.keystone}), chacun avec ses meilleures runes :`,
        "",
    );
    table(
        ["Hypothèse", "Avance"],
        [
            ["Réglage normal", signed(compare({}))],
            ["Bonus en % additionnés", signed(compare({ additive: true }))],
            [
                "0,35 s perdue par compétence à viser",
                signed(compare({ castDelay: 0.35 })),
            ],
            [
                "Yun Tal et Muramana sans aucun cumul",
                signed(compare({ stacked: 0 })),
            ],
            [
                "Aube et crépuscule ne répète rien",
                signed(compare({ noRepeat: true })),
            ],
            [
                champion === "kaisa" ? "Q seul" : "W seul",
                signed(compare({ simple: true })),
            ],
            [
                "Tout à la fois",
                signed(
                    compare({
                        additive: true,
                        castDelay: 0.35,
                        noRepeat: true,
                        stacked: 0,
                        simple: true,
                    }),
                ),
            ],
        ],
    );

    const worst = Math.min(
        ...[
            { additive: true },
            { castDelay: 0.35 },
            { stacked: 0 },
            { noRepeat: true },
            { simple: true },
        ].map(compare),
    );
    say(
        worst > 0.05
            ? `**Verdict : solide sur le papier.** L'avance reste d'au moins ${signed(worst)} quand on retire une hypothèse.`
            : `**Verdict : fragile.** Sans l'une de ces hypothèses, l'avance tombe à ${signed(worst)}.`,
        "",
    );

    const foes = targets(stage.level, stage.items);
    say("### Détail contre le combattant, conditions réalistes", "");
    table(
        [
            "Build",
            "Dégâts en 3 s",
            "Temps pour tuer",
            "Dégâts/s pour 1000 or",
            "Physique / magique / brut",
            "Compétences",
        ],
        [finalist, rival].map((c) => {
            const r = best(
                prepare({ patch: now, champion, level: stage.level, ...c }),
                foes[1],
                CONDITIONS[1],
            );
            const total = r.damage[2];
            return [
                label(c),
                String(Math.round(r.damage[0])),
                `${r.kill.toFixed(1)} s`,
                (
                    (r.killed ? foes[1].hp : total) /
                    Math.min(15, r.kill) /
                    (c.gold / 1000)
                ).toFixed(0),
                r.split.map((x) => pct(x / total)).join(" / "),
                r.rotation,
            ];
        }),
    );

    const order = purchaseOrder(now, champion, finalist);
    say(
        `Ordre d'achat conseillé : ${order.order.map((id) => now.items[id].nameFr).join(" → ")}. Le pire ordre tue ${pct(order.spread - 1)} moins vite pendant la montée en puissance.`,
        "",
    );

    const old = (await read(`étapes-${BEFORE}-${champion}-3-60`)).sort(
        (a, b) => speed(a, 1) - speed(b, 1),
    )[0];
    const change = (c: Candidate) =>
        speed(evaluate(before, champion, stage, c.items, c.boots, c.runes), 1) /
            speed(
                evaluate(now, champion, stage, c.items, c.boots, c.runes),
                1,
            ) -
        1;
    const fine = (x: number) =>
        `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(100 * x)
            .toFixed(1)
            .replace(".", ",")} %`;
    say(`### Effet du patch ${BEFORE} → ${NOW}`, "");
    table(
        ["", "Vitesse pour tuer"],
        [
            ["Build le plus joué", fine(change(rival))],
            ["Build trouvé", fine(change(finalist))],
            ["Meilleur build de chaque patch", fine(speed(old, 1) / lead - 1)],
        ],
    );
}
function quickestWhenHard(all: Candidate[]) {
    return all.reduce((a, b) => (speed(b, 2) < speed(a, 2) ? b : a));
}
await Bun.write(`${import.meta.dir}/../RAPPORT.md`, out.join("\n"));
console.log(out.join("\n"));
