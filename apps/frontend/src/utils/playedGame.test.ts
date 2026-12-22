/// <reference types="bun" />
import { describe, expect, it } from "bun:test";
import { createPlayedGameWatcher } from "./playedGame";

const always = () => true;

function setup() {
    let clock = 1_000_000;
    const history = new Map<number, "partial" | "complete">();
    let reads = 0;
    const found: number[] = [];
    const watcher = createPlayedGameWatcher({
        read: async (id) => {
            reads++;
            return history.get(id) ?? "missing";
        },
        found: (id) => found.push(id),
        now: () => clock,
    });
    return {
        watcher,
        found,
        reads: () => reads,
        arrives: (id: number, state: "partial" | "complete" = "complete") =>
            history.set(id, state),
        wait: (ms: number) => (clock += ms),
    };
}

describe("createPlayedGameWatcher", () => {
    it("tells once the game is in the history, and only once", async () => {
        const t = setup();
        t.watcher.playing(2);
        t.wait(3_000);
        await t.watcher.check(always);
        expect(t.found).toEqual([]);
        t.arrives(2);
        t.wait(5_000);
        await t.watcher.check(always);
        t.wait(5_000);
        await t.watcher.check(always);
        expect(t.found).toEqual([2]);
    });

    it("asks nothing when no game was played", async () => {
        const t = setup();
        await t.watcher.check(always);
        expect(t.reads()).toBe(0);
    });

    it("asks every 5 s, and stops after 10 min", async () => {
        const t = setup();
        t.watcher.playing(2);
        await t.watcher.check(always);
        t.wait(1_000);
        await t.watcher.check(always);
        expect(t.reads()).toBe(1);
        t.wait(11 * 60_000);
        await t.watcher.check(always);
        t.arrives(2);
        t.wait(5_000);
        await t.watcher.check(always);
        expect(t.reads()).toBe(1);
        expect(t.found).toEqual([]);
    });

    it("waits for the timeline, and does without it in the end", async () => {
        const t = setup();
        t.watcher.playing(2);
        t.arrives(2, "partial");
        await t.watcher.check(always);
        expect(t.found).toEqual([]);
        t.wait(11 * 60_000);
        await t.watcher.check(always);
        expect(t.found).toEqual([2]);
    });

    it("leaves the last game for the one that follows it", async () => {
        const t = setup();
        t.watcher.playing(2);
        t.watcher.playing(3);
        t.arrives(2);
        await t.watcher.check(always);
        expect(t.found).toEqual([]);
    });
});
