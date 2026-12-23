/// <reference types="bun" />
import { describe, expect, it } from "bun:test";
import { isRunAccount } from "./runAccount";

const game = (gameId: number, championKey: string) => ({ gameId, championKey });

describe("isRunAccount", () => {
    const run = {
        owner: undefined,
        puuid: "me",
        known: [game(1, "22"), game(2, "51")],
        history: [game(2, "51"), game(3, "64")],
    };

    it("goes by the account kept", () => {
        expect(isRunAccount({ ...run, owner: "me", history: [] })).toBe(true);
        expect(isRunAccount({ ...run, owner: "other" })).toBe(false);
    });

    it("goes by the games when no account was kept", () => {
        expect(isRunAccount(run)).toBe(true);
        expect(isRunAccount({ ...run, history: [game(7, "51")] })).toBe(false);
    });

    it("does not take a premade who was in the same game", () => {
        expect(isRunAccount({ ...run, history: [game(2, "64")] })).toBe(false);
    });

    it("takes a run without games yet", () => {
        expect(isRunAccount({ ...run, known: [] })).toBe(true);
    });
});
