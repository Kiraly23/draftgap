/** Une partie d'un calcul long ; voir run.ts. */
import { baskets, optimum, search } from "./budget";
import { RUNES } from "./scenarios";
import { loadPatch } from "./data";
import {
    buildOf,
    finalists,
    shortlist,
    SITUATIONS,
    trials,
} from "./situations";

declare const self: Worker;
const shared: Record<string, number> = {};
self.onmessage = async ({ data }) => {
    if (data.limits) {
        Object.assign(shared, data.limits);
        return;
    }
    const patch = await loadPatch(data.version);
    const { champion, part, parts } = data;
    if (data.mode === "recherche")
        postMessage({
            result: await search(
                patch,
                champion,
                part,
                parts,
                shared,
                (name, final) => postMessage({ name, final }),
            ),
        });
    else if (data.mode === "affiner")
        postMessage({
            result: data.jobs.map((job: { items: string[]; boots: string }) =>
                optimum(
                    patch,
                    champion,
                    job.items,
                    job.boots,
                    RUNES,
                    0,
                    baskets,
                ),
            ),
        });
    else if (data.mode === "tri")
        postMessage({ result: shortlist(patch, champion, part, parts) });
    else if (data.mode === "finale")
        postMessage({
            result: data.jobs.map(
                (job: { situation: number; items: string[]; boots: string }) =>
                    finalists(patch, champion, SITUATIONS[job.situation], [
                        job,
                    ])[0],
            ),
        });
    else if (data.mode === "essais")
        postMessage({
            result: data.jobs.map(
                (job: { situation: number; final: never }) => ({
                    ...job,
                    trial: trials(
                        buildOf(patch, champion, job.final),
                        SITUATIONS[job.situation],
                    ),
                }),
            ),
        });
};
