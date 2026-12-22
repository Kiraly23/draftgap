/// <reference types="bun" />
import { expect, it } from "bun:test";
import { createSerialQueue } from "./serial";

it("ends a task before the next one starts, even after a failure", async () => {
    const run = createSerialQueue();
    const log: string[] = [];
    let release = () => {};
    const first = run(async () => {
        log.push("start A");
        await new Promise<void>((resolve) => (release = resolve));
        log.push("end A");
        throw new Error("A");
    });
    const second = run(async () => void log.push("start B"));
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(log).toEqual(["start A"]);
    release();
    await expect(first).rejects.toThrow("A");
    await second;
    expect(log).toEqual(["start A", "end A", "start B"]);
});
