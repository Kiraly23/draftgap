/// <reference types="bun" />
import { describe, expect, it } from "bun:test";
import { startObsRecording } from "./obs";

function obs(active: boolean, start: () => Promise<Record<string, any>>) {
    const asked: string[] = [];
    return {
        asked,
        request: (type: string) => {
            asked.push(type);
            return type === "StartRecord"
                ? start()
                : Promise.resolve({ outputActive: active });
        },
    };
}

describe("startObsRecording", () => {
    it("owns a recording OBS confirmed", async () => {
        expect(await startObsRecording(obs(false, async () => ({})))).toBe(true);
    });

    it("leaves alone one that was already on", async () => {
        const o = obs(true, async () => ({}));
        expect(await startObsRecording(o)).toBe(false);
        expect(o.asked).not.toContain("StartRecord");
    });

    it("never owns one OBS did not confirm", async () => {
        const o = obs(false, () => Promise.reject(new Error("no answer")));
        await expect(startObsRecording(o)).rejects.toThrow("no answer");
    });
});
