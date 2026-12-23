/// <reference types="bun" />
import { describe, expect, it } from "bun:test";
import { createAccountTracker } from "./accountTracker";

const always = () => true;

function setup() {
    let clock = 0;
    let client: string | null = "A";
    let shown: string | undefined;
    const tracker = createAccountTracker<string>({
        read: async () => client,
        apply: (account) => (shown = account),
        now: () => clock,
    });
    return {
        tracker,
        shown: () => shown,
        logIn: (account: string | null) => (client = account),
        wait: (ms: number) => (clock += ms),
    };
}

describe("createAccountTracker", () => {
    it("sees an account changed 5 s before a draft or a game", async () => {
        const t = setup();
        await t.tracker.check(false, always);
        t.logIn("B");
        t.wait(5_000);
        expect(await t.tracker.check(true, always)).toBe(false);
        expect(t.shown()).toBe("A");
        await t.tracker.enter(always);
        expect(t.shown()).toBe("B");
    });

    it("sees it in the menu after 15 s", async () => {
        const t = setup();
        await t.tracker.check(false, always);
        t.logIn("B");
        t.wait(15_001);
        await t.tracker.check(true, always);
        expect(t.shown()).toBe("B");
    });

    it("forgets the account at once, then reads the next one", async () => {
        const t = setup();
        await t.tracker.check(false, always);
        t.tracker.forget();
        expect(t.shown()).toBeUndefined();
        t.logIn(null);
        await t.tracker.check(false, always);
        expect(t.shown()).toBeUndefined();
        t.logIn("B");
        await t.tracker.check(false, always);
        expect(t.shown()).toBe("B");
    });

    it("drops an answer that comes after the stop", async () => {
        const t = setup();
        await t.tracker.check(false, () => false);
        expect(t.shown()).toBeUndefined();
    });
});
