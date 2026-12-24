/**
 * Calculs longs d'un champion, écrits dans out/.
 * Usage : bun src/run.ts <patch> <champion> recherche|affiner|situations [processus]
 */
import { mkdirSync } from "node:fs";
import {
    enter,
    keptBuilds,
    limits,
    LISTS,
    merge,
    relist,
    type Final,
    type Search,
} from "./budget";
import { yieldToGames } from "./guard";
import { SITUATIONS } from "./situations";

const [version, champion, mode, count = "12"] = process.argv.slice(2);
const parts = +count;
const started = performance.now();
await yieldToGames();

/** Répartit un calcul ; `heard` reçoit les messages en cours de route. */
async function spread<T>(
    message: (part: number) => object,
    heard: (data: never, tell: (news: object) => void) => void = () => {},
) {
    const workers = Array.from(
        { length: parts },
        () => new Worker(new URL("./worker.ts", import.meta.url).href),
    );
    const busy = new Set(workers);
    const tell = (news: object) => {
        for (const w of busy) w.postMessage(news);
    };
    return Promise.all(
        workers.map(
            (worker, part) =>
                new Promise<T>((resolve, reject) => {
                    worker.onerror = (e) => reject(new Error(e.message));
                    worker.onmessage = ({ data }) => {
                        if (!("result" in data)) {
                            heard(data as never, tell);
                            return;
                        }
                        busy.delete(worker);
                        worker.terminate();
                        resolve(data.result);
                    };
                    worker.postMessage({
                        version,
                        champion,
                        part,
                        parts,
                        ...message(part),
                    });
                }),
        ),
    );
}
const write = (name: string, value: unknown) => {
    mkdirSync(`${import.meta.dir}/../out`, { recursive: true });
    return Bun.write(
        `${import.meta.dir}/../out/${name}-${version}-${champion}.json`,
        JSON.stringify(value),
    );
};
const time = () => `${((performance.now() - started) / 1000).toFixed(0)} s`;

const mine = <T>(list: T[], part: number) =>
    list.filter((_, i) => i % parts === part);
async function refine(all: Search) {
    const jobs = keptBuilds(all.lists);
    const solved = await spread<Final[][]>((part) => ({
        mode: "affiner",
        jobs: mine(jobs, part),
    }));
    const lists = relist(solved.flat());
    await write("recherche", { ...all, lists });
    console.log(champion, `${jobs.length} builds gardés, affinés,`, time());
}

if (mode === "affiner")
    await refine(
        await Bun.file(
            `${import.meta.dir}/../out/recherche-${version}-${champion}.json`,
        ).json(),
    );
else if (mode === "recherche") {
    const best: Search["lists"] = Object.fromEntries(
        Object.keys(LISTS).map((k) => [k, []]),
    );
    const all = merge(
        await spread<Search>(
            () => ({ mode }),
            (data: { name: string; final: Final }, tell) => {
                if (enter(best, data.name, data.final))
                    tell({ limits: limits(best) });
            },
        ),
    );
    await write("recherche", all);
    await refine(all);
    console.log(
        champion,
        `${all.solved} calculés en entier sur ${all.builds} builds,`,
        `borne/vrai au pire ${all.worst.toFixed(3)} sur ${all.checked},`,
        time(),
    );
} else if (mode === "situations") {
    type Entry = { items: string[]; boots: string; value: number };
    const lists = await spread<Entry[][]>(() => ({ mode: "tri" }));
    const jobs = SITUATIONS.flatMap((_, situation) =>
        lists
            .flatMap((l) => l[situation])
            .sort((a, b) => a.value - b.value)
            .slice(0, 40)
            .map((entry) => ({ situation, ...entry })),
    );
    type Done = { situation: number; final: Final; value: number };
    // `finalists` nomme la situation : on remet son numéro.
    const solved = (
        await spread<(Omit<Done, "situation"> & { situation: string })[]>(
            (part) => ({ mode: "finale", jobs: mine(jobs, part) }),
        )
    )
        .flat()
        .map((x) => ({
            ...x,
            situation: SITUATIONS.findIndex((s) => s.name === x.situation),
        }));
    const top = SITUATIONS.flatMap((_, situation) =>
        solved
            .filter((x) => x.situation === situation)
            .sort((a, b) => a.value - b.value)
            .slice(0, 10),
    );
    await write("situations", top);
    console.log(champion, `${jobs.length} finalistes,`, time());
} else throw new Error("recherche, affiner ou situations");
