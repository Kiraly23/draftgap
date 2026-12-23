/// <reference types="bun" />
import { describe, expect, it } from "bun:test";
import {
    TIMELINE_WAIT_MS,
    awaitsTimeline,
} from "@draftgap/core/src/focus/lcu-games";
import { GIVE_UP_MS, createPlayedGameWatcher } from "./playedGame";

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
        leaves: (id: number) => history.delete(id),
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

    it("asks every 5 s, and then stops", async () => {
        const t = setup();
        t.watcher.playing(2);
        await t.watcher.check(always);
        t.wait(1_000);
        await t.watcher.check(always);
        expect(t.reads()).toBe(1);
        t.wait(GIVE_UP_MS + 1);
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
        t.wait(GIVE_UP_MS + 1);
        await t.watcher.check(always);
        expect(t.found).toEqual([2]);
    });

    it("does without the timeline only once the readers do too", async () => {
        const t = setup();
        // Last seen 30 s before its end
        const game = { gameCreation: 1_000_000 + 30_000, gameDuration: 0 };
        t.watcher.playing(2);
        t.arrives(2, "partial");
        await t.watcher.check(always);
        t.wait(TIMELINE_WAIT_MS + 1);
        await t.watcher.check(always);
        expect(t.found).toEqual([]);
        t.wait(GIVE_UP_MS - TIMELINE_WAIT_MS);
        await t.watcher.check(always);
        expect(t.found).toEqual([2]);
        const now = 1_000_000 + GIVE_UP_MS + 1;
        expect(awaitsTimeline(game, undefined, now)).toBe(false);
    });

    it("still follows the last game when the next one starts", async () => {
        const t = setup();
        t.watcher.playing(2);
        t.watcher.playing(3);
        t.arrives(2);
        await t.watcher.check(always);
        expect(t.found).toEqual([2]);
    });

    it("is not held up by a game that never gets there", async () => {
        const t = setup();
        t.watcher.playing(1);
        t.watcher.awaiting(2);
        t.watcher.awaiting(2);
        t.wait(5_000);
        await t.watcher.check(always);
        t.arrives(2);
        t.wait(5_000);
        await t.watcher.check(always);
        t.wait(GIVE_UP_MS + 1);
        await t.watcher.check(always);
        expect(t.found).toEqual([2]);
    });

    it("remembers a game was there when a later read fails", async () => {
        const t = setup();
        t.watcher.playing(2);
        t.arrives(2, "partial");
        await t.watcher.check(always);
        t.leaves(2);
        t.wait(5_000);
        await t.watcher.check(always);
        t.wait(GIVE_UP_MS + 1);
        await t.watcher.check(always);
        expect(t.found).toEqual([2]);
    });

    it("follows a game the app did not see, without starting over", async () => {
        const t = setup();
        t.arrives(2, "partial");
        t.watcher.awaiting(2);
        t.wait(5_000);
        await t.watcher.check(always);
        expect(t.found).toEqual([]);
        t.arrives(2);
        // Asked for again by another screen: not started over
        t.watcher.awaiting(2);
        t.wait(5_000);
        await t.watcher.check(always);
        expect(t.found).toEqual([2]);
    });

    it("gives a game it was asked for back at the end, whatever it is", async () => {
        const t = setup();
        t.watcher.awaiting(2);
        t.wait(GIVE_UP_MS + 1);
        await t.watcher.check(always);
        expect(t.found).toEqual([2]);
    });
});
