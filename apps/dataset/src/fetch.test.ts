import { afterEach, describe, expect, test } from "bun:test";
import { fetchPage, SourceUnavailable } from "./fetch";

const realFetch = globalThis.fetch;
afterEach(() => void (globalThis.fetch = realFetch));

function answer(...answers: [number, string][]) {
    let calls = 0;
    globalThis.fetch = (async () => {
        const [status, text] = answers[Math.min(calls++, answers.length - 1)];
        return new Response(text, { status });
    }) as unknown as typeof fetch;
    return () => calls;
}
const get = () => fetchPage("https://x.test", JSON.parse, undefined, [0, 0]);

describe("fetchPage", () => {
    test("waits out an error page", async () => {
        answer([502, "<html>"], [200, "<html>"], [200, '{"a":1}']);
        expect(await get()).toEqual({ a: 1 });
    });
    test("says so when the site never answers", async () => {
        const calls = answer([503, "<html>"]);
        expect(get()).rejects.toBeInstanceOf(SourceUnavailable);
        await get().catch(() => {});
        expect(calls()).toBe(6);
    });
    test("does not insist on a refusal", async () => {
        const calls = answer([403, "<html>"]);
        await expect(get()).rejects.toBeInstanceOf(SourceUnavailable);
        expect(calls()).toBe(1);
    });
    test("takes a 404 for an answer", async () => {
        answer([404, "<html>"]);
        const error = await get().catch((e) => e);
        expect(error).not.toBeInstanceOf(SourceUnavailable);
    });
});
