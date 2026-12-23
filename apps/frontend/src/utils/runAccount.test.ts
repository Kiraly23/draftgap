/// <reference types="bun" />
import { describe, expect, it } from "bun:test";
import { isRunAccount } from "./runAccount";

describe("isRunAccount", () => {
    const run = { owner: undefined, puuid: "me", known: [1, 2], history: [2] };

    it("goes by the account kept", () => {
        expect(isRunAccount({ ...run, owner: "me", history: [] })).toBe(true);
        expect(isRunAccount({ ...run, owner: "other" })).toBe(false);
    });

    it("goes by the games when no account was kept", () => {
        expect(isRunAccount(run)).toBe(true);
        expect(isRunAccount({ ...run, history: [7] })).toBe(false);
    });

    it("takes a run without games yet", () => {
        expect(isRunAccount({ ...run, known: [], history: [7] })).toBe(true);
    });
});
