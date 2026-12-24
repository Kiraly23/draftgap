/**
 * La recherche accélérée contre une recherche sans aucune élimination.
 *
 *   bun verification/exhaustive.ts [processus]          espaces réduits, complets,
 *                                                       et la vraie recherche dessus
 *   bun verification/exhaustive.ts [processus] elimines espace entier : des builds
 *                                                       éliminés, recalculés
 * Les morceaux finis sont dans out/exhaustif/ : à vider après un changement
 * du moteur.
 */
import {
    baskets,
    bounder,
    leftover,
    margin,
    LISTS,
    optimum,
    ranked,
    search,
    setupOf,
    usefulBaskets,
    type Final,
} from "../src/budget";
import { loadPatch, type Patch } from "../src/data";
import { yieldToGames } from "../src/guard";
import { indicators, pareto } from "../src/indicators";
import { compatible, offensiveItems } from "../src/items";
import { RUNES } from "../src/scenarios";
import { BOOTS } from "../src/search";

const patch = await loadPatch("16.24");
const CHAMPIONS = ["kaisa", "kogmaw", "jinx", "xayah", "vayne", "ezreal"];
const all = offensiveItems(patch);
/** Tirage reproductible. */
function draw(seed: number) {
    let x = seed;
    return () => {
        x = (x * 1103515245 + 12345) % 2147483648;
        return x / 2147483648;
    };
}
function some<T>(list: T[], count: number, random: () => number) {
    const left = [...list];
    return Array.from(
        { length: Math.min(count, left.length) },
        () => left.splice(Math.floor(random() * left.length), 1)[0],
    );
}
const SPACES: Record<string, (champion: number) => string[]> = {
    critique: () =>
        "3031 3032 3036 3033 6676 2523 3508 6699 3046 3094 6675 6694".split(
            " ",
        ),
    impact: () =>
        "6672 3124 3302 3153 3085 3091 3032 3036 6676 3046 3115 3087".split(
            " ",
        ),
    puissance: () =>
        "2510 3115 3089 3100 3135 3137 4645 6655 3146 6653 4646 3124".split(
            " ",
        ),
    "hybride AD/AP": () =>
        "3146 3087 3124 2510 3302 3100 3004 3078 3115 6676 3032 3135".split(
            " ",
        ),
    // Le plus d'or restant : c'est là que les composants comptent le plus.
    "bon marché": () =>
        "2065 3504 6616 6617 4005 2512 3085 3046 3094 6675 6695 6696".split(
            " ",
        ),
    hasard: (champion) => some(all, 12, draw(100 + champion)),
};
type Build = { items: string[]; boots: string };
const space = (pool: string[]) =>
    pool
        .flatMap((a, i) =>
            pool
                .slice(i + 1)
                .flatMap((b, j) =>
                    pool.slice(i + j + 2).map((c) => [a, b, c].sort()),
                ),
        )
        .flatMap((items) => BOOTS.map((boots): Build => ({ items, boots })))
        .filter(
            ({ items, boots }) =>
                leftover(patch, items, boots) >= 0 &&
                compatible([...items, boots].map((id) => patch.items[id])),
        );
type Solved = Build & {
    bounds: number[];
    /** Par rune : tous les achats, puis les achats gardés par le filtre. */
    full: number[];
    kept: number[];
    final: Final;
};
const byRune = (finals: Final[]) =>
    RUNES.map((r) => finals.find((f) => f.runes === r)!.pace);

const [count = "12", mode = "reduits", task] = process.argv.slice(2);
const running = new Set<Bun.Subprocess>();
// Les parties sont arrêtées par celui qui les a lancées.
if (mode !== "part")
    await yieldToGames(() => running.forEach((child) => child.kill()));
/** Partage un travail entre des copies de ce fichier. */
async function spread<T>(job: object): Promise<T[]> {
    const parts = await Promise.all(
        Array.from({ length: +count }, async (_, part) => {
            const child = Bun.spawn(
                [
                    "bun",
                    import.meta.path,
                    count,
                    "part",
                    JSON.stringify({ ...job, part }),
                ],
                { stderr: "inherit" },
            );
            running.add(child);
            const text = await new Response(child.stdout).text();
            running.delete(child);
            if (await child.exited) throw new Error("partie en échec");
            return JSON.parse(text) as T[];
        }),
    );
    return parts.flat();
}
/** Garde chaque morceau : un calcul arrêté reprend où il en était. */
async function saved<T>(name: string, compute: () => Promise<T>): Promise<T> {
    const file = Bun.file(`${import.meta.dir}/../out/exhaustif/${name}.json`);
    if (await file.exists()) return file.json();
    const result = await compute();
    await Bun.write(file, JSON.stringify(result));
    return result;
}
const mine = <T>(list: T[], part: number) =>
    list.filter((_, i) => i % +count === part);

if (mode === "part") {
    const job = JSON.parse(task) as {
        champion: string;
        pool?: string[];
        limit?: number[];
        /** La vraie recherche, sur ces espaces. */
        real?: string[][];
        part: number;
    };
    const { champion, part } = job;
    const bound = bounder(patch, champion);
    if (job.real) {
        const done = [];
        for (const pool of mine(job.real, part)) {
            // Les autres objets finis disparaissent, le reste est inchangé.
            const items = Object.fromEntries(
                Object.entries(patch.items).filter(
                    ([id]) => !all.includes(id) || pool.includes(id),
                ),
            );
            const reduced: Patch = { ...patch, items };
            const found = await search(reduced, champion);
            done.push({
                pool,
                solved: found.solved,
                paces: Object.fromEntries(
                    Object.entries(found.lists).map(([name, l]) => [
                        name,
                        l.map((f) => f.pace),
                    ]),
                ),
            });
        }
        console.log(JSON.stringify(done));
    } else if (job.pool)
        console.log(
            JSON.stringify(
                mine(space(job.pool), part).map(({ items, boots }): Solved => {
                    const full = optimum(
                        patch,
                        champion,
                        items,
                        boots,
                        RUNES,
                        0,
                        baskets,
                    )!;
                    return {
                        items,
                        boots,
                        bounds: bound(items, boots),
                        full: byRune(full),
                        kept: byRune(
                            optimum(
                                patch,
                                champion,
                                items,
                                boots,
                                RUNES,
                                0,
                                usefulBaskets,
                            )!,
                        ),
                        final: full[0],
                    };
                }),
            ),
        );
    else {
        // Éliminés au seuil du 25e : 100 tirés au hasard, et 40 au plus près
        // de la limite parmi 1 500.
        const [cut] = job.limit!;
        const seen = some(mine(space(all), part), 1500, draw(7 + part))
            .map((b) => ({
                ...b,
                bound: Math.min(...bound(b.items, b.boots)),
            }))
            .filter((b) => b.bound > cut * margin(champion));
        const near = [...seen].sort((a, b) => a.bound - b.bound).slice(0, 40);
        console.log(
            JSON.stringify(
                [...new Set([...seen.slice(0, 100), ...near])].map((b) => ({
                    ...b,
                    pace: optimum(patch, champion, b.items, b.boots)![0].pace,
                })),
            ),
        );
    }
    process.exit();
}

if (mode === "elimines") {
    for (const champion of CHAMPIONS) {
        const { lists } = await Bun.file(
            `${import.meta.dir}/../out/recherche-16.24-${champion}.json`,
        ).json();
        const cut = lists.tous.at(-1).pace as number;
        const found = await saved(`elimines-${champion}`, () =>
            spread<Build & { bound: number; pace: number }>({
                champion,
                limit: [cut],
            }),
        );
        const best = found.reduce((a, b) => (b.pace < a.pace ? b : a));
        const ratios = found.map((f) => f.bound / f.pace).sort((a, b) => b - a);
        console.log(
            champion.padEnd(8),
            `${found.length} éliminés recalculés, ${found.filter((f) => f.pace < cut).length} auraient dû entrer dans les ${lists.tous.length} premiers ;`,
            `le plus rapide est ${(100 * (best.pace / cut - 1)).toFixed(1)} % derrière le dernier gardé ;`,
            `borne dépassée ${ratios.filter((r) => r > 1).length} fois, au pire ${ratios[0].toFixed(3)}`,
        );
    }
    process.exit();
}

const key = (b: Build) => `${b.items}|${b.boots}`;
/** La recherche de budget.ts, avec une liste de `size` builds. */
function accelerated(
    builds: Solved[],
    size: number,
    slack: number,
    within = 0,
) {
    const top: { b: Solved; pace: number }[] = [];
    let solved = 0;
    for (const b of [...builds].sort(
        (x, y) => Math.min(...x.bounds) - Math.min(...y.bounds),
    )) {
        const limit =
            top.length < size
                ? Infinity
                : Math.max(
                      top[size - 1].pace,
                      within ? top[0].pace / within : 0,
                  );
        const useful = RUNES.flatMap((_, r) =>
            b.bounds[r] <= limit * slack ? [b.kept[r]] : [],
        );
        if (!useful.length) continue;
        solved++;
        top.push({ b, pace: Math.min(...useful) });
        top.sort((x, y) => x.pace - y.pace);
        if (!within) top.splice(size);
    }
    return { top, solved };
}
const front = (champion: string, finals: Final[]) => {
    const lead = Math.min(...finals.map((f) => f.pace));
    return pareto(
        finals
            .filter((f) => f.pace <= lead / 0.9)
            .map((f) => ({
                f,
                ...indicators(patch, setupOf(patch, champion, f)),
            })),
    ).map((x) => key(x.f));
};
const HYBRID = (b: Build) =>
    ["mFlatPhysicalDamageMod", "mFlatMagicDamageMod"].every((stat) =>
        b.items.some((id) => patch.items[id].stats[stat]),
    );
const rows: Record<string, string | number>[] = [];
const total = {
    builds: 0,
    runs: 0,
    over: 0,
    beyond: 0,
    worst: 0,
    filtered: 0,
    filter: 1,
    hybrids: 0,
    hybridsLost: 0,
    listsWrong: 0,
    lists: 0,
};
for (const [index, champion] of CHAMPIONS.entries()) {
    const spaces = Object.entries(SPACES).map(([name, pool]) => ({
        name,
        pool: pool(index),
    }));
    // La vraie recherche, telle qu'elle tourne d'habitude, espace par espace.
    const reals = await saved(`reel-${champion}`, () =>
        spread<{
            pool: string[];
            solved: number;
            paces: Record<string, number[]>;
        }>({ champion, real: spaces.map((s) => s.pool) }),
    );
    for (const { name, pool } of spaces) {
        const builds = await saved(
            `${champion}-${name.replace("/", "+")}`,
            () => spread<Solved>({ champion, pool }),
        );
        const best = (b: Solved) => Math.min(...b.full);
        const truth = [...builds].sort((a, b) => best(a) - best(b));
        /** Ceux des `size` premiers qui manquent ou sont moins bien notés. */
        const missed = (size: number) => {
            const { top, solved } = accelerated(builds, size, margin(champion));
            const got = new Map(top.map((t) => [key(t.b), t.pace]));
            const last = top.at(-1)!.pace;
            const lost = truth.slice(0, size).filter((b) => {
                const pace = got.get(key(b));
                return pace === undefined
                    ? best(b) < last * (1 - 1e-9)
                    : pace > best(b) * (1 + 1e-9);
            });
            return { lost, solved, top };
        };
        // Toutes les listes de la vraie recherche, contre la vérité.
        const real = reals.find((r) => r.pool.join() === pool.join())!;
        for (const [list, l] of Object.entries(LISTS)) {
            const every = builds
                .map((b) =>
                    Math.min(
                        ...b.full.filter((_, r) => l.takes(b.items, RUNES[r])),
                    ),
                )
                .filter((pace) => pace < Infinity);
            const exact = ranked(
                list,
                every.map((pace) => ({ pace })),
            ).map((x) => x.pace);
            total.lists++;
            if (
                exact.length !== real.paces[list].length ||
                exact.some(
                    (pace, i) =>
                        Math.abs(real.paces[list][i] / pace - 1) > 1e-9,
                )
            ) {
                total.listsWrong++;
                console.log("LISTE FAUSSE", champion, name, list);
            }
        }
        const ratios = builds.flatMap((b) =>
            b.bounds.map((x, r) => x / b.full[r]),
        );
        const filtered = builds.map((b) => Math.min(...b.kept) / best(b));
        const [one, ten, hundred] = [1, 10, 100].map(missed);
        const line = front(
            champion,
            builds.map((b) => b.final),
        );
        const seen = new Set(
            front(
                champion,
                accelerated(
                    builds,
                    LISTS.tous.size,
                    margin(champion),
                    LISTS.tous.within,
                ).top.map((t) => t.b.final),
            ),
        );
        const hybrids = truth.slice(0, 100).filter(HYBRID);
        total.builds += builds.length;
        total.runs += ratios.length;
        total.over += ratios.filter((r) => r > 1 + 1e-9).length;
        total.beyond += ratios.filter((r) => r > margin(champion)).length;
        total.worst = Math.max(total.worst, ...ratios);
        total.filtered += filtered.filter((r) => r > 1 + 1e-9).length;
        total.filter = Math.max(total.filter, ...filtered);
        total.hybrids += hybrids.length;
        total.hybridsLost += hundred.lost.filter(HYBRID).length;
        rows.push({
            champion,
            espace: name,
            builds: builds.length,
            "calculés réels": real.solved,
            "manqués /1": one.lost.length,
            "(calculés)": one.solved,
            "/10": ten.lost.length,
            "(calculés) ": ten.solved,
            "/100": hundred.lost.length,
            "(calculés)  ": hundred.solved,
            "AD+AP /100": hybrids.length,
            "borne au pire": Math.max(...ratios).toFixed(3),
            "filtre au pire": Math.max(...filtered).toFixed(4),
            "à 10 %": builds.filter((b) => best(b) <= best(truth[0]) / 0.9)
                .length,
            "frontière vue": `${line.filter((k) => seen.has(k)).length}/${line.length}`,
        });
        console.log(Object.values(rows.at(-1)!).join(" | "));
    }
}
console.table(rows);
console.log(total);
await Bun.write(
    `${import.meta.dir}/../out/exhaustif.json`,
    JSON.stringify({ rows, total }),
);
