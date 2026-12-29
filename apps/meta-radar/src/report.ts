/**
 * Écrit out/rapport-<champion>.md à partir de la recherche déjà faite par
 * run.ts. Sans champion : les lance tous et assemble RAPPORT.md.
 */
import before from "../data/avant.json";
import { FACTORS, factorial, lead as advance } from "./biases";
import {
    holdings,
    LEVEL,
    LISTS,
    margin,
    optimum,
    setupOf,
    type Final,
    type Search,
} from "./budget";
import { loadPatch } from "./data";
import {
    BUDGET,
    goldAt,
    levelAt,
    minuteAt,
    RHYTHMS,
    START,
    type Rhythm,
} from "./economy";
import { indicators, INDICATORS, pareto, UTILITY } from "./indicators";
import { compatible, offensiveItems, OMITTED } from "./items";
import { fights, scenes } from "./montecarlo";
import {
    bestPath,
    cheapestEvolution,
    cumulated,
    curve,
    evolutionPaths,
    MINUTES,
    thresholds,
} from "./progress";
import { CONDITIONS, targets } from "./scenarios";
import { BOOTS, evaluate, mean, speed } from "./search";
import { prepare, type Options } from "./simulate";
import { buildOf, score, SITUATIONS, trials } from "./situations";

const NOW = "16.24";
const patch = await loadPatch(NOW);
const previous = await loadPatch("16.23");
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
    const read = (name: string) =>
        Bun.file(
            `${import.meta.dir}/../out/${name}-${NOW}-${champion}.json`,
        ).json();
    const all: Search = await read("recherche");
    const same = (a: string[], b: string[]) =>
        [...a].sort().join() === [...b].sort().join();
    /** Le meilleur départ, les meilleurs composants et runes pour ces objets. */
    const complete3 = (items: string[]): Final =>
        BOOTS.flatMap((boots) =>
            (optimum(patch, champion, items, boots) ?? []).slice(0, 1),
        ).reduce((a, b) => (b.pace < a.pace ? b : a));
    const finals = all.lists.tous;
    const popular = complete3(study.popular);
    const lead = finals[0].pace;
    const old = before[champion as "kaisa"];
    const oldWinner = complete3(old.items);

    say(
        `# ${study.name}`,
        "",
        `## Au même or : ${BUDGET - START} après l'objet de départ, niveau ${LEVEL}`,
        "",
        `${all.builds.toLocaleString("fr-FR")} builds possibles. Objets, bottes, départ, composants et runes sont choisis ensemble.`,
        "",
    );
    const row = (label: string, f: Final) => [
        label,
        names(f.items),
        n(f.boots),
        n(f.starter),
        f.extras.length ? names(f.extras) : "—",
        f.runes.keystone,
        pct(lead / f.pace),
    ];
    table(
        ["", "Build", "Bottes", "Départ", "En plus", "Rune", "Vitesse"],
        [
            ...finals.slice(0, 5).map((f, i) => row(`${i + 1}`, f)),
            ...(finals.slice(0, 5).some((f) => same(f.items, old.items))
                ? []
                : [row("Gagnant avant l'audit", oldWinner)]),
            row("Le plus joué", popular),
        ],
    );
    say(
        `Avance du premier sur le plus joué : ${signed(popular.pace / lead - 1)} (avant l'audit : ${signed(old.avance)}).`,
        "",
        `Contrôle : ${all.solved.toLocaleString("fr-FR")} builds calculés avec tous leurs achats, les autres éliminés par une borne. Sur ${all.checked} builds tirés au hasard et refaits sans raccourci, la borne se trompe de ${pct(Math.max(0, all.worst - 1))} au pire, pour ${pct(margin(champion) - 1)} de marge. Contrôle constaté, pas une preuve.`,
        "",
        "Le meilleur build quand on retire un favori :",
        "",
    );
    table(
        ["Sans", "Build", "Rune", "Vitesse"],
        Object.keys(LISTS)
            .slice(1)
            .map((name) => {
                const f = all.lists[name][0];
                return [
                    name.replace("sans ", ""),
                    names(f.items),
                    f.runes.keystone,
                    pct(lead / f.pace),
                ];
            }),
    );

    // Montée en puissance : ordre, place des bottes et objet de départ.
    const wanted: Final[] = [...study.compare.map(complete3), popular];
    const pool = [
        ...finals
            .slice(0, 15)
            .filter((f) => !wanted.some((w) => same(w.items, f.items))),
        ...wanted,
        ...Object.values(all.lists)
            .slice(1)
            .flatMap((l) => l.slice(0, 2)),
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

    const rhythms = [...Object.keys(RHYTHMS), "déjà faits"] as Rhythm[];
    if (
        shown.some((p) =>
            p.path.order.some((id) => id === "3032" || id === "3004"),
        )
    ) {
        say(
            "Avance cumulée selon le rythme d'acquisition des cumuls (Yun Tal : 1, 1,5 ou 2 attaques par sbire tué, hypothèse) :",
            "",
        );
        const all = MINUTES.map(goldAt);
        const total = (p: (typeof paths)[number], rhythm: Rhythm) =>
            cumulated(curve(patch, champion, p.path, all, rhythm));
        table(
            ["Ordre d'achat", ...rhythms],
            shown
                .filter((p) => p !== reference)
                .map((p) => [
                    names(p.path.order, " → "),
                    ...rhythms.map((r) =>
                        signed(total(reference, r) / total(p, r) - 1),
                    ),
                ]),
        );
    }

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
        say(
            "Seuils théoriques par pas de 25 or, avec l’objet de départ conservé et six cases. Ces achats isolent les évolutions et ne constituent pas des builds conseillés.",
            "",
        );
        const goals = [
            ["Q", { ad: true, speed: false }],
            ["E", { ad: false, speed: true }],
            ["Q et E", { ad: true, speed: true }],
        ] as const;
        table(
            ["Évolution", "Départ", "Or", "Achats"],
            goals.flatMap(([label, goal]) =>
                ["1086", "1055"].map((starter) => {
                    const found = cheapestEvolution(patch, goal, starter)!;
                    return [label, n(starter), cell(found), names(found.items)];
                }),
            ),
        );
        const tried = [
            ...new Map(
                pool.map((f) => [[...f.items].sort().join(), f]),
            ).values(),
        ]
            .slice(0, 12)
            .flatMap((f) => evolutionPaths(patch, f));
        const least = (value: (p: (typeof tried)[number]) => number) =>
            tried.reduce((a, b) =>
                value(b) < value(a) ||
                (value(b) === value(a) && b.score < a.score)
                    ? b
                    : a,
            );
        const strongest = least((p) => p.score);
        const close = tried.filter((p) => p.score <= strongest.score * 1.03);
        const balanced = close.reduce((a, b) =>
            Math.max(b.Q, b.E) < Math.max(a.Q, a.E) ||
            (Math.max(b.Q, b.E) === Math.max(a.Q, a.E) && b.score < a.score)
                ? b
                : a,
        );
        say(
            `Chemins vers un vrai build, détours compris : ${tried.length.toLocaleString("fr-FR")} essayés. Un détour est un composant acheté pour l'évolution, réutilisé ou revendu à 70 %.`,
            "",
        );
        const when = (gold: number) =>
            gold === Infinity
                ? "jamais avant 13 500"
                : `${gold} or, ${Math.round(minuteAt(gold))}e min`;
        table(
            [
                "Objectif",
                "Départ et ordre",
                "Détour",
                "Q",
                "E",
                "Perdu à la revente",
                "Puissance cumulée",
            ],
            (
                [
                    ["Q le plus tôt", least((p) => p.Q)],
                    ["E le plus tôt", least((p) => p.E)],
                    ["Q et E le plus tôt", least((p) => Math.max(p.Q, p.E))],
                    ["Puissance cumulée", strongest],
                    ["Compromis", balanced],
                ] as const
            ).map(([label, p]) => [
                label,
                `${n(p.path.starter)} : ${names(p.path.order, " → ")}`,
                p.path.detour
                    ? `${names(p.path.detour.items)} avant ${n(p.path.order[p.path.detour.at])}`
                    : "—",
                when(p.Q),
                when(p.E),
                `${Math.round(p.lost)} or`,
                signed(strongest.score / p.score - 1),
            ]),
        );
        say(
            "Compromis : les deux évolutions au plus tôt, en gardant 97 % de la meilleure puissance cumulée. L'or est compté par pas de 250.",
            "",
        );
    }

    // Situations.
    type Top = { situation: number; final: Final; value: number };
    const top: Top[] = await read("situations");
    const winners = SITUATIONS.map((_, i) =>
        top.find((x) => x.situation === i)!,
    );
    say(
        "## Selon la situation",
        "",
        "Pour chaque situation, le meilleur build, choisi pour elle. « Tout tuer » : probabilité sur 400 combats tirés au sort.",
        "",
    );
    table(
        [
            "Situation",
            "Meilleur build",
            "Rune",
            "Face au plus joué",
            "Face au premier du classement général",
        ],
        winners.map(({ final, value }, i) => {
            const s = SITUATIONS[i];
            const than = (f: Final) =>
                score(buildOf(patch, champion, f), s) / value - 1;
            return [
                `**${s.name}** (${s.about})`,
                names(final.items),
                final.runes.keystone,
                signed(than(popular)),
                signed(than(finals[0])),
            ];
        }),
    );
    const small = (x: number) => String(Math.round(x));
    table(
        [
            "Situation",
            "Build",
            "Tue la 1re cible",
            "Tout tuer",
            "Survie",
            "Dégâts",
            "Dont zone",
            "Temps à attaquer",
        ],
        SITUATIONS.flatMap((s, i) =>
            (
                [
                    ["meilleur", winners[i].final],
                    ["plus joué", popular],
                ] as const
            ).map(([label, f]) => {
                const t = trials(buildOf(patch, champion, f), s);
                return [
                    s.name,
                    label,
                    pct(t.first),
                    pct(t.all),
                    s.options.threat
                        ? `${pct(t.alive)}, fini en ${sec(t.end)}`
                        : "sans menace",
                    small(t.damage),
                    s.options.clumped ? small(t.area) : "—",
                    pct(t.attacking),
                ];
            }),
        ),
    );

    // Combats au hasard.
    const list = scenes(4000);
    const foes = targets(LEVEL, 3);
    const build = (f: Final) => prepare(setupOf(patch, champion, f));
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
        ...indicators(patch, setupOf(patch, champion, f)),
    }));
    const near = scored.filter((s) => s.f.pace <= lead / 0.9);
    const front = pareto(near);
    const fastest = scored[0];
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
                        ? signed(winner.value[k] / fastest.value[k] - 1)
                        : count(k, winner.value[k]),
                    speedy ? "—" : count(k, fastest.value[k]),
                ];
            }),
    );

    // Pourquoi le premier gagne.
    const without = all.lists["sans aucun des trois"][0];
    say(
        "## Pourquoi il gagne",
        "",
        "Avance du premier du classement en temps pour tuer, une hypothèse changée à la fois :",
        "",
    );
    const tests: [string, Options][] = [
        ["Bonus en % additionnés", { additive: true }],
        ["0,35 s perdue par compétence à viser", { castDelay: 0.35 }],
        ["Même pause après chaque attaque", { fixedPause: true }],
        [SIMPLE[champion], { simple: true }],
    ];
    const rivals = [popular, without];
    const against = rivals.map((r) => factorial(patch, champion, finals[0], r));
    const gap = (x: number) => signed(Math.exp(x) - 1);
    table(
        [
            "Hypothèse",
            "Face au plus joué",
            `Face au meilleur sans les trois (${names(without.items)})`,
        ],
        [
            ["Réglage normal", ...against.map((a) => gap(a.base))],
            [
                "Cumuls pleins dès l'achat (avant l'audit)",
                ...rivals.map((r) =>
                    gap(
                        advance(patch, champion, finals[0], r, [
                            { name: "", charge: "pleine" },
                        ]),
                    ),
                ),
            ],
            ...FACTORS.map((f, i) => [
                f.name,
                ...against.map((a) => gap(a.leads[1 << i])),
            ]),
            ...tests.map(([name, options]) => [
                name,
                ...rivals.map((r) =>
                    gap(
                        advance(patch, champion, finals[0], r, [
                            { name, options },
                        ]),
                    ),
                ),
            ]),
        ],
    );
    const best3 = (name: string) => Math.log(all.lists[name][0].pace / lead);
    const [yunTal, dominik, both, blades, none] = [
        "sans Yun Tal",
        "sans Dominik",
        "sans Yun Tal ni Dominik",
        "sans Déluge de lames",
        "sans aucun des trois",
    ].map(best3);
    const loss = (x: number) => pct(Math.exp(x) - 1);
    const extra = (x: number) =>
        Math.abs(x) < 0.01
            ? "à peu près autant que séparément"
            : x > 0
              ? `${pct(x)} de plus que séparément, donc ils se remplacent l'un l'autre`
              : `${pct(-x)} de moins que séparément, donc ils se renforcent`;
    say(
        `Ce que chacun apporte au meilleur build possible, une fois remplacé au mieux : Yun Tal ${loss(yunTal)}, Dominik ${loss(dominik)}, Déluge de lames ${loss(blades)}.`,
        "",
        `Retirer Yun Tal et Dominik ensemble coûte ${loss(both)}, ${extra(both - yunTal - dominik)}. Retirer les trois coûte ${loss(none)}, ${extra(none - both - blades)}.`,
        "",
    );
    const pair = [...against[0].pairs].sort(
        (a, b) => Math.abs(b.value) - Math.abs(a.value),
    )[0];
    const flip = against.map((a) => a.flips[0]);
    say(
        `Toutes les combinaisons des cinq hypothèses ont été essayées. La plus forte interaction face au plus joué : « ${FACTORS[pair.i].name} » et « ${FACTORS[pair.j].name} » (${gap(pair.value)}).`,
        "",
        ...["au plus joué", "au meilleur sans les trois"].map((who, i) =>
            flip[i]
                ? `- Face ${who}, le classement s'inverse avec : ${flip[i].names.join(" + ") || "le réglage normal"} (${gap(flip[i].x)}). ${against[i].flips.length} cas sur 32.`
                : `- Face ${who}, aucune des 32 combinaisons n'inverse le classement.`,
        ),
        "",
    );
    await Bun.write(
        `${import.meta.dir}/../out/resume-${champion}.json`,
        JSON.stringify({
            name: study.name,
            before: { items: old.items, lead: old.avance },
            after: {
                items: finals[0].items,
                rune: finals[0].runes.keystone,
                lead: popular.pace / lead - 1,
            },
            oldNow: popular.pace / oldWinner.pace - 1,
            without: {
                items: without.items,
                lead: popular.pace / without.pace - 1,
            },
            cost: [yunTal, dominik, blades].map((x) => Math.exp(x) - 1),
            flips: against[0].flips.length,
            situations: winners.map((w) => w.final.items),
        }),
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
        return time(previous) / time(patch) - 1;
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
        "| **Mesuré** | Or par minute et niveau par or : médianes et moyennes de 21 984 parties d'ADC, surtout Maître et plus, patchs 16.13 à 16.18 ; sbires tués, transformation de la Manamune et minute de la quête |",
        "| **Supposé** | Objets des cibles, temps passé à attaquer, précision, contrôles subis, attaques par sbire (cumuls de Yun Tal), menaces et boucliers |",
        "",
        "Ce n'est ni un winrate ni une prédiction de winrate. Un * marque un objet dont un effet de dégâts n'est pas calculé.",
        "",
    );

    const all = await Promise.all(
        Object.keys(STUDY).map((id) =>
            Bun.file(`${root}/out/resume-${id}.json`).json(),
        ),
    );
    say("## Avant et après l'audit", "");
    table(
        [
            "",
            "Gagnant avant",
            "Avance avant",
            "Le même, recalculé",
            "Gagnant après",
            "Avance après",
            "Meilleur sans Yun Tal, Dominik ni Déluge",
        ],
        all.map((x) => [
            `**${x.name}**`,
            names(x.before.items),
            signed(x.before.lead),
            signed(x.oldNow),
            `${names(x.after.items)} (${x.after.rune})`,
            signed(x.after.lead),
            `${names(x.without.items)}, ${signed(x.without.lead)}`,
        ]),
    );
    say(
        "Avance : vitesse pour tuer face au build le plus joué, au même or et avec ses meilleures runes. Une avance négative dans la dernière colonne : sans les trois favoris, rien ne bat le plus joué équipé de Déluge de lames.",
        "",
        "Ce que perd le meilleur build quand on retire un favori et qu'on le remplace au mieux :",
        "",
    );
    table(
        [
            "",
            "Yun Tal",
            "Dominik",
            "Déluge de lames",
            "Combinaisons d'hypothèses qui rendent le plus joué meilleur",
        ],
        all.map((x) => [
            `**${x.name}**`,
            ...x.cost.map((c: number) => pct(1 - 1 / (1 + c))),
            `${x.flips} sur 32`,
        ]),
    );
    const winners = all.flatMap((x) => x.situations as string[][]);
    const count = (id: string) =>
        winners.filter((items) => items.includes(id)).length;
    say(
        `Dans les ${winners.length} couples champion et situation, Yun Tal est dans le meilleur build ${count("3032")} fois et Dominik ${count("3036")} fois.`,
        "",
    );

    for (const id of Object.keys(STUDY))
        out.push(await Bun.file(`${root}/out/rapport-${id}.md`).text());
    await Bun.write(`${root}/RAPPORT.md`, out.join("\n"));
}
