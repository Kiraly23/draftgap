/// <reference types="bun" />
import { describe, expect, it } from "bun:test";
import { startPolling } from "./poll";

const tick = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));

describe("startPolling", () => {
    it("repeats until stopped", async () => {
        let steps = 0;
        const stop = startPolling(async () => {
            steps++;
            return 0;
        });
        await tick(30);
        stop();
        const seen = steps;
        expect(seen).toBeGreaterThan(1);
        await tick(20);
        expect(steps).toBe(seen);
    });

    it("does not start again when stopped during a request", async () => {
        let steps = 0;
        let answer = () => {};
        let applied = false;
        const stop = startPolling(async (active) => {
            steps++;
            await new Promise<void>((resolve) => (answer = resolve));
            if (active()) applied = true;
            return 0;
        });
        stop();
        answer();
        await tick(20);
        expect(steps).toBe(1);
        expect(applied).toBe(false);
    });
});
