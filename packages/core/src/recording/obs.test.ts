import { describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import { obsAuthentication, identifyMessage, requestMessage } from "./obs";

const sha = (s: string) => createHash("sha256").update(s).digest("base64");

describe("obsAuthentication", () => {
    it("hashes as obs-websocket 5 asks: password+salt, then +challenge", async () => {
        const expected = sha(sha("hunter2" + "salty") + "chall");
        expect(await obsAuthentication("hunter2", "salty", "chall")).toBe(
            expected,
        );
    });
});

describe("messages", () => {
    it("identifies with the authentication only when asked for one", () => {
        expect(identifyMessage()).toEqual({ op: 1, d: { rpcVersion: 1 } });
        expect(identifyMessage("abc")).toEqual({
            op: 1,
            d: { rpcVersion: 1, authentication: "abc" },
        });
    });

    it("wraps a request with its id", () => {
        expect(requestMessage("StartRecord", "7")).toEqual({
            op: 6,
            d: { requestType: "StartRecord", requestId: "7" },
        });
    });
});
