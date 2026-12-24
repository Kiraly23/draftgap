/**
 * Écrit out/rapport-<champion>.md à partir de la recherche déjà faite par
 * run.ts. Sans champion : les lance tous et assemble RAPPORT.md.
 */
import {
    BUDGET,
    equalBudget,
    holdings,
    LEVEL,
    price,
    type Final,
} from "./budget";
import { loadPatch } from "./data";
import { indicators, INDICATORS, pareto, UTILITY } from "./indicators";
import { compatible, offensiveItems, OMITTED } from "./items";
import { fights, scenes } from "./montecarlo";
import {
    bestPath,
    curve,
    goldAt,
    levelAt,
    minuteAt,
    MINUTES,
    thresholds,
} from "./progress";
import { CONDITIONS, targets } from "./scenarios";
import {
    BOOTS,
    evaluate,
    everyBest,
    mean,
    speed,
    STARTERS,
    withEveryRune,
    type Full,
} from "./search";
import { prepare, type Options } from "./simulate";

const NOW = "16.24";
const patch = await loadPatch(NOW);
const before = await loadPatch("16.23");
const PARTS = 6;
const KEEP = 400;
/** Repères : les plus joués sur OP.GG le 24 décembre 2026, et les builds à comparer. */
const STUDY: Record<
    string,
    { name: string; popular: string[]; compare: string[][] }
> = {
    kaisa: {
        name: "Kai'Sa",
        popular: ["6672", "3124", "3302"],
        compare: [
            ["3032", "3036", "6676"],
            ["3032", "6672", "3036"],
            ["3032", "3124", "3036"],
        ],
    },
    kogmaw: {
        name: "Kog'Maw",
        popular: ["3124", "6675", "3302"],
        compare: [["2510", "3115", "4645"]],
    },
    jinx: { name: "Jinx", popular: ["2523", "3085", "3031"], compare: [] },
    xayah: { name: "Xayah", popular: ["3032", "6675", "3031"], compare: [] },
    vayne: { name: "Vayne", popular: ["3153", "3124", "3302"], compare: [] },
    ezreal: { name: "Ezreal", popular: ["3078", "3004", "3161"], compare: [] },
};
/** Enchaînement gardé quand on retire toutes les autres compétences. */
const SIMPLE: Record<string, string> = {
    kaisa: "Q seul",
    kogmaw: "W seul",
    jinx: "Mitrailleuse seule",
    xayah: "W et E seuls",
    vayne: "Q seul",
    ezreal: "Q seul",
};
const SHORT: Record<string, string> = {
    "3006": "Jambières",
    "3020": "Sorcier",
    "1086": "Arc de Doran",
    "1055": "Lame de Doran",
    "3032": "Yun Tal",
    "3036": "Dominik",
    "3124": "Guinsoo",
    "6672": "Kraken",
    "2523": "Hexoptique",
    "3115": "Nashor",
};
const n = (id: string) =>
    (SHORT[id] ?? patch.items[id].nameFr) + (id in OMITTED ? " *" : "");
const names = (ids: string[], sep = " + ") => ids.map(n).join(sep);
const pct = (x: number) => `${Math.round(100 * x)} %`;
const signed = (x: number, digits = 0) =>
    `${x >= 0 ? "+" : "−"}${Math.abs(100 * x)
        .toFixed(digits)
        .replace(".", ",")} %`;
const sec = (x: number) => `${x.toFixed(1).replace(".", ",")} s`;
const out: string[] = [];
const say = (...lines: string[]) => out.push(...lines);
const table = (head: string[], rows: string[][]) =>
    say(
        `| ${head.join(" | ")} |`,
        `|${head.map(() => "---").join("|")}|`,
        ...rows.map((r) => `| ${r.join(" | ")} |`),
        "",
    );

for (const [champion, study] of Object.entries(STUDY).filter(
    ([id]) => id === process.argv[2],
)) {
    const all: Full[] = (
        await Promise.all(
            Array.from({ length: PARTS }, (_, i) =>
                Bun.file(
                    `${import.meta.dir}/../out/runes-${NOW}-${champion}-3-${i}.json`,
                ).json(),
            ),
        )
    ).flat();
    const ranked = [...all].sort((a, b) => everyBest(a) - everyBest(b));
    const same = (a: string[], b: string[]) =>
        [...a].sort().join() === [...b].sort().join();
    const find = (items: string[]) =>
        BOOTS.map(
            (boots) =>
                all.find((b) => b.boots === boots && same(b.items, items)) ??
                withEveryRune(
                    patch,
                    champion,
                    { level: LEVEL, items: 3 },
                    items,
                    boots,
                ),
        ).reduce((a, b) => (everyBest(b) < everyBest(a) ? b : a));
    const finals = equalBudget(patch, champion, ranked.slice(0, KEEP));
    const played = find(study.popular);
    // Un repère trop cher de quelques pièces reçoit ce qui lui manque.
    const cost =
        price(patch, [...played.items, played.boots]) +
        Math.max(...STARTERS.map((id) => patch.items[id].gold));
    const popular = equalBudget(
        patch,
        champion,
        [played],
        Math.max(BUDGET, cost),
    )[0];
    const lead = finals[0].pace;
    const cut = lead / everyBest(ranked[KEEP - 1]);
    const gain = Math.max(...finals.map((f) => f.bare / f.pace - 1));
    const rank =
        ranked.filter((b) => everyBest(b) < everyBest(played)).length + 1;

    say(
        `# ${study.name}`,
        "",
        `## Au même or : ${BUDGET}, niveau ${LEVEL}`,
        "",
        `${all.length.toLocaleString("fr-FR")} builds essayés, chacun avec 8 choix de runes et 2 objets de départ. L'or restant achète le composant le plus utile. Le build le plus joué est ${rank}e.`,
        "",
    );
    const row = (f: Final) => [
        names(f.items),
        n(f.boots),
        n(f.starter),
        f.extra ? n(f.extra) : "—",
        f.runes.keystone,
        pct(lead / f.pace),
    ];
    table(
        ["Build", "Bottes", "Départ", "En plus", "Rune", "Vitesse"],
        [...finals.slice(0, 10), popular].map(row),
    );
    say(
        `Dernière ligne : le plus joué. Contrôle : le ${KEEP}e build est à ${pct(cut)} et l'or restant n'apporte jamais plus de ${pct(gain)}, donc aucun build écarté n'atteint ${pct(cut * (1 + gain))}.${cost > BUDGET ? ` Le plus joué coûte ${cost - BUDGET} or de trop : on les lui offre.` : ""}`,
        "",
    );

    // Montée en puissance : ordre, place des bottes et objet de départ.
    const wanted: Final[] = [
        ...study.compare.map(
            (items) => equalBudget(patch, champion, [find(items)])[0],
        ),
        popular,
    ];
    const pool = [
        ...finals
            .slice(0, 25)
            .filter((f) => !wanted.some((w) => same(w.items, f.items))),
        ...wanted,
    ];
    const paths = pool
        .map((f) => ({ f, ...bestPath(patch, champion, f)[0] }))
        .sort((a, b) => a.score - b.score);
    const pick = (f: Final) =>
        paths.find((p) => p.f === f) ??
        paths.find((p) => same(p.f.items, f.items))!;
    const shown = [
        ...new Set([paths[0], pick(finals[0]), ...wanted.map(pick)]),
    ];
    const reference = pick(popular);
    say(
        "## Montée en puissance",
        "",
        `De la ${MINUTES[0]}e à la ${MINUTES.at(-1)}e minute, avec l'or médian mesuré. Pour chaque build, le meilleur ordre d'achat parmi 36.`,
        "",
    );
    table(
        ["Ordre d'achat", "Départ", "Puissance cumulée face au plus joué"],
        shown.map((p) => [
            names(p.path.order, " → "),
            n(p.path.starter),
            p === reference
                ? "référence"
                : signed(reference.score / p.score - 1),
        ]),
    );
    const marks = [6, 9, 12, 15, 18, 21, 23, 28, 33];
    say(
        "Vitesse pour tuer face au plus joué, minute par minute. Après le troisième objet, chaque build est complété par les deux objets les plus utiles.",
        "",
    );
    const complete = (p: (typeof paths)[number]) => {
        const order = [...p.path.order];
        for (const stage of [
            { level: 15, items: 4 },
            { level: 16, items: 5 },
        ]) {
            const core = order.filter((id) => !patch.items[id].boots);
            const next = everyNext(core, p.f.boots, stage, champion, p.f);
            order.push(next);
        }
        return { ...p.path, order };
    };
    const golds = marks.map(goldAt);
    const lines = shown.map((p) => ({
        p,
        path: complete(p),
        points: curve(patch, champion, complete(p), golds),
    }));
    const base = lines[shown.indexOf(reference)];
    table(
        ["Minute", ...marks.map(String)],
        [
            ["Or médian", ...golds.map((g) => String(Math.round(g)))],
            ["Niveau", ...golds.map((g) => String(levelAt(g)))],
            ...lines
                .filter((l) => l !== base)
                .map((l) => [
                    names(l.path.order, " → "),
                    ...l.points.map((x, i) =>
                        signed(base.points[i].pace / x.pace - 1),
                    ),
                ]),
        ],
    );

    if (champion === "kaisa") {
        say(
            "## Évolutions de Kai'Sa",
            "",
            "Or total à partir duquel l'évolution est acquise et le reste, composants compris.",
            "",
        );
        const cell = (p?: { gold: number; level: number }) =>
            p
                ? `${p.gold} or, niv. ${p.level}, ${Math.round(minuteAt(p.gold))}e min`
                : "jamais avant 17 000";
        table(
            ["Ordre d'achat", "Départ", "Q", "E"],
            shown.flatMap((p) =>
                ["1086", "1055"].map((starter) => {
                    const t = thresholds(patch, champion, {
                        ...p.path,
                        starter,
                    });
                    return [
                        names(p.path.order, " → "),
                        n(starter),
                        cell(t.Q),
                        cell(t.E),
                    ];
                }),
            ),
        );
    }

    // Combats au hasard.
    const list = scenes(4000);
    const foes = targets(LEVEL, 3);
    const build = (f: Final) =>
        prepare({
            patch,
            champion,
            level: LEVEL,
            items: holdings(f),
            boots: f.boots,
            runes: f.runes,
        });
    const duel = [
        ...new Map(
            [finals[0], ...wanted].map((f) => [[...f.items].sort().join(), f]),
        ).values(),
    ];
    say(
        "## Combats tirés au sort",
        "",
        `${list.length.toLocaleString("fr-FR")} combats par cible, les mêmes pour tous les builds. Varient : critiques, compétences touchées (40 à 90 %), temps d'attaque (60 à 100 %), immobilisations, une à trois cibles proches, résistances (± 20 %) et PV (± 10 %).`,
        "",
    );
    for (const [i, foe] of foes.entries()) {
        const runs = duel.map((f) => ({ f, r: fights(build(f), foe, list) }));
        const rival = runs.find((x) => same(x.f.items, study.popular))!;
        say(`**Cible : ${foe.name}** (${Math.round(foe.hp)} PV)`, "");
        table(
            [
                "Build",
                "Bon combat",
                "Médian",
                "Mauvais combat",
                "Tue en 2 s",
                "3 s",
                "5 s",
                "8 s",
                "Avant sa fuite",
                "Plus rapide que le plus joué",
            ],
            runs.map(({ f, r }) => [
                names(f.items),
                sec(r.good),
                sec(r.median),
                sec(r.bad),
                ...r.within.map(pct),
                pct(r.beforeEscape),
                f === rival.f
                    ? "—"
                    : pct(
                          r.kills.filter((k, j) => k < rival.r.kills[j])
                              .length / list.length,
                      ),
            ]),
        );
        if (i === 0)
            say(
                "Bon et mauvais combat : un sur dix fait mieux, un sur dix fait pire. « Avant sa fuite » : la cible reste entre 2 et 10 s à portée.",
                "",
            );
    }

    // Compromis.
    const scored = finals.map((f) => ({
        f,
        ...indicators(patch, {
            champion,
            level: LEVEL,
            items: holdings(f),
            boots: f.boots,
            runes: f.runes,
        }),
    }));
    const near = scored.filter((s) => s.f.pace <= lead / 0.9);
    const front = pareto(near);
    const top = scored[0];
    say(
        "## Meilleurs compromis",
        "",
        `${near.length} builds gardent au moins 90 % de la meilleure vitesse ; ${front.length} ne sont battus partout par aucun autre. Pour chaque qualité, le meilleur d'entre eux, comparé au plus rapide :`,
        "",
    );
    const keys = (
        Object.keys(INDICATORS) as (keyof typeof INDICATORS)[]
    ).filter((k) => k !== "sustained");
    const count = (k: string, x: number) =>
        k === "evolutions"
            ? String(x)
            : k === "sustain"
              ? `${Math.round(x)}/s`
              : String(Math.round(x));
    table(
        ["Qualité", "Build", "Vitesse", "Valeur", "Le plus rapide a"],
        keys
            .filter((k) => k !== "evolutions" || champion === "kaisa")
            .map((k) => {
                const winner = front.reduce((a, b) =>
                    b.value[k] > a.value[k] * 1.0001 ||
                    (Math.abs(b.value[k] / a.value[k] - 1) < 0.0001 &&
                        b.f.pace < a.f.pace)
                        ? b
                        : a,
                );
                const speedy = k === "tank" || k === "robust";
                const tags = winner.f.items
                    .map((id) => UTILITY[id])
                    .filter(Boolean);
                return [
                    INDICATORS[k],
                    `${names(winner.f.items)}, ${n(winner.f.boots)}${tags.length ? ` (${tags.join(", ")})` : ""}`,
                    pct(lead / winner.f.pace),
                    speedy
                        ? signed(winner.value[k] / top.value[k] - 1)
                        : count(k, winner.value[k]),
                    speedy ? "—" : count(k, top.value[k]),
                ];
            }),
    );

    // Une hypothèse retirée à la fois.
    const rivalRun = popular;
    const compare = (f: Final, options: Options) => {
        const time = (x: Final) =>
            speed(
                evaluate(
                    patch,
                    champion,
                    { level: LEVEL, items: 3 },
                    holdings(x),
                    x.boots,
                    x.runes,
                    CONDITIONS,
                    options,
                    3,
                ),
                1,
            );
        return time(rivalRun) / time(f) - 1;
    };
    const tests: [string, Options][] = [
        ["Réglage normal", {}],
        ["Bonus en % additionnés", { additive: true }],
        ["0,35 s perdue par compétence à viser", { castDelay: 0.35 }],
        ["Yun Tal sans aucun cumul", { stacked: 0 }],
        ["Aube et crépuscule ne répète rien", { noRepeat: true }],
        [SIMPLE[champion], { simple: true }],
    ];
    const judged = duel.filter((f) => !same(f.items, study.popular));
    say("## Avance sur le plus joué, une hypothèse retirée à la fois", "");
    table(
        ["Hypothèse", ...judged.map((f) => names(f.items))],
        tests.map(([label, options]) => [
            label,
            ...judged.map((f) => signed(compare(f, options))),
        ]),
    );
    const change = (f: Final) => {
        const time = (p: typeof patch) =>
            mean(
                evaluate(
                    p,
                    champion,
                    { level: LEVEL, items: 3 },
                    holdings(f),
                    f.boots,
                    f.runes,
                    [CONDITIONS[1]],
                    {},
                    3,
                ).kills,
            );
        return time(before) / time(patch) - 1;
    };
    say(
        `Effet du patch ${NOW} sur la vitesse : ${signed(change(finals[0]), 1)} pour le plus rapide, ${signed(change(popular), 1)} pour le plus joué.`,
        "",
    );
}

/** Objet suivant qui aide le plus, au palier donné. */
function everyNext(
    core: string[],
    boots: string,
    stage: { level: number; items: number },
    champion: string,
    f: Final,
) {
    return offensiveItems(patch)
        .filter((id) => !core.includes(id))
        .filter((id) =>
            compatible([...core, boots, id].map((x) => patch.items[x])),
        )
        .map((id) => ({
            id,
            pace: evaluate(
                patch,
                champion,
                stage,
                [...core, id],
                boots,
                f.runes,
                [CONDITIONS[1]],
            ),
        }))
        .reduce((a, b) => (speed(b.pace, 0) < speed(a.pace, 0) ? b : a)).id;
}
const root = `${import.meta.dir}/..`;
if (process.argv[2])
    await Bun.write(
        `${root}/out/rapport-${process.argv[2]}.md`,
        out.join("\n"),
    );
else {
    await Promise.all(
        Object.keys(STUDY).map(
            (id) =>
                Bun.spawn(["bun", import.meta.path, id], { stderr: "inherit" })
                    .exited,
        ),
    );
    say(
        "# Moteur mécanique : résultats",
        "",
        `Patch ${NOW}. Fichier produit par \`bun run report\`.`,
        "",
        "| | |",
        "|---|---|",
        "| **Simulé** | Toutes les vitesses, dégâts et probabilités ci-dessous |",
        "| **Mesuré** | Or par minute et niveau par or : médianes et moyennes de 21 984 parties d'ADC, surtout Maître et plus, patchs 16.13 à 16.18 |",
        "| **Supposé** | Objets des cibles, temps passé à attaquer, précision, contrôles subis, cumuls de Yun Tal déjà faits |",
        "",
        "Ce n'est ni un winrate ni une prédiction de winrate. Un * marque un objet dont un effet de dégâts n'est pas calculé.",
        "",
    );

    for (const id of Object.keys(STUDY))
        out.push(await Bun.file(`${root}/out/rapport-${id}.md`).text());
    await Bun.write(`${root}/RAPPORT.md`, out.join("\n"));
}
