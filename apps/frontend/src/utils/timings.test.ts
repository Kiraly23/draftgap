import { describe, expect, it } from "bun:test";
import { createTimings, parseTimings, Timings } from "./timings";

function setup(saved: Timings = {}) {
    let time = 0;
    let waiting: (() => void)[] = [];
    let disk = saved;
    const t = createTimings({
        load: () => disk,
        save: (next) => void (disk = next),
        now: () => time,
        later: (run) => void waiting.push(run),
    });
    return {
        t, disk: () => disk, at: (ms: number) => void (time = ms),
        settle: () => { const now = waiting; waiting = []; now.forEach((run) => run()); },
    };
}

describe("timings", () => {
    it("keeps each moment apart, with its longest freeze and what caused it", () => {
        const { t, disk, at, settle } = setup();
        const pick = t.begin("pick");
        t.step("calcul", () => at(80));
        at(100);
        pick();
        // Told after the fact, as the browser does
        t.freeze(0, 90);
        t.freeze(95, 60);
        const ban = (at(1000), t.begin("ban"));
        at(1010);
        ban();
        settle();
        expect(disk()).toEqual({
            pick: [{ ms: 100, freeze: 90, cause: "calcul" }],
            ban: [{ ms: 10, freeze: 0, cause: undefined }],
        });
    });

    it("counts a freeze outside of any moment on its own", () => {
        const { t, disk, settle } = setup();
        t.freeze(5000, 200);
        settle();
        expect(disk()).toEqual({ other: [{ ms: 200, freeze: 200, cause: undefined }] });
    });

    it("leaves out what was hidden, and ends a moment once", () => {
        const { t, disk, settle } = setup();
        t.begin("pick")(false);
        const mode = t.begin("mode");
        mode();
        mode();
        settle();
        expect(Object.keys(disk())).toEqual(["mode"]);
        expect(disk().mode).toHaveLength(1);
    });

    it("keeps the last hundred between sessions, and no damaged one", () => {
        const { t, disk, settle } = setup(parseTimings({
            pick: [...Array(100).fill({ ms: 1, freeze: 0 }), { ms: "x" }, null], nonsense: [1], ban: 4,
        }));
        t.begin("pick")();
        settle();
        expect(disk().pick).toHaveLength(100);
        expect(disk().pick!.at(-1)!.ms).toBe(0);
        expect(Object.keys(disk())).toEqual(["pick"]);
        t.clear();
        expect(disk()).toEqual({});
    });
});
