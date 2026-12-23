import { describe, expect, it } from "bun:test";
import { EMPTY_HISTORY, PersonalHistory } from "@draftgap/core/src/draft/personal-history";
import type { LcuGame } from "@draftgap/core/src/focus/lcu-games";
import { createHistorySync, HistoryClient } from "./historySync";

const game = (gameId: number): LcuGame => ({
    gameId, gameCreation: gameId * 1000, gameDuration: 1800, queueId: 420,
    participantIdentities: [{ participantId: 1, player: { puuid: "me" } }],
    // Smite: the one role that needs no map
    participants: [{ participantId: 1, championId: 64, spell1Id: 11, stats: { win: true } }],
});
const all = Array.from({ length: 450 }, (_, i) => game(450 - i));
const yes = () => true;

function setup(client: Partial<HistoryClient> = {}) {
    let history: PersonalHistory = EMPTY_HISTORY;
    const asked: number[] = [];
    const read: number[] = [];
    const sync = createHistorySync({
        client: {
            list: async (_, from, to) => (asked.push(from), all.slice(from, to + 1)),
            mastery: async () => [{ championId: 64, championPoints: 9000 }],
            account: async () => "me",
            game: async (id) => (read.push(id), game(id)),
            timeline: async () => null,
            ...client,
        },
        history: () => history,
        update: (_, change) => void (history = change(history)),
        pause: async () => {},
    });
    return { sync, asked, read, history: () => history };
}

describe("history sync", () => {
    it("reads everything once, then only what is new", async () => {
        const { sync, asked, read, history } = setup();
        await sync("me", yes, yes);
        expect(history().games).toHaveLength(450);
        expect(history().mastery).toEqual({ 64: 9000 });
        expect(history().games.every((g) => g.roleRead && g.role === 1)).toBe(true);
        const pages = asked.length;
        await sync("me", yes, yes);
        expect(asked.length).toBe(pages + 1);
        expect(read).toHaveLength(450);
        expect(history().games).toHaveLength(450);
    });

    it("stops when the client serves the same page again", async () => {
        let calls = 0;
        const { sync, history } = setup({ list: async () => (calls++, all.slice(0, 20)) });
        await sync("me", yes, yes);
        expect(calls).toBe(2);
        expect(history().games).toHaveLength(20);
    });

    it("keeps the first pages if the client refuses to go further", async () => {
        const { sync, history } = setup({
            list: async (_, from) => {
                if (from) throw new Error("400");
                return all.slice(0, 200);
            },
        });
        await sync("me", yes, () => false);
        expect(history().games).toHaveLength(200);
        expect(history().syncedAt).toBeGreaterThan(0);
        await expect(setup({ list: async () => { throw new Error("gone"); } })
            .sync("me", yes, yes)).rejects.toThrow("gone");
    });

    it("writes nothing of an account that logged out meanwhile", async () => {
        let here = true;
        const left = setup({ list: async () => ((here = false), all.slice(0, 20)) });
        await left.sync("me", () => here, yes);
        expect(left.history()).toEqual(EMPTY_HISTORY);

        const swapped = setup({ account: async () => "someone else" });
        await swapped.sync("me", yes, () => false);
        expect(swapped.history().mastery).toEqual({});
    });

    it("reads no full game outside of the menu, and gives up on a silent client", async () => {
        const drafting = setup();
        await drafting.sync("me", yes, () => false);
        expect(drafting.read).toEqual([]);

        let tries = 0;
        const silent = setup({ game: async () => { tries++; throw new Error("no"); } });
        await silent.sync("me", yes, yes);
        expect(tries).toBe(3);
        expect(silent.history().games.some((g) => g.roleRead)).toBe(false);
    });
});
