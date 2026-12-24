import { describe, expect, it } from "bun:test";
import { EMPTY_HISTORY, MAX_HISTORY_GAMES, parseHistory, PersonalHistory } from "@draftgap/core/src/draft/personal-history";
import type { LcuGame } from "@draftgap/core/src/focus/lcu-games";
import { createHistorySync, HistoryClient } from "./historySync";

const game = (gameId: number): LcuGame => ({
    gameId, gameCreation: gameId * 1000, gameDuration: 1800, queueId: 420,
    participantIdentities: [{ participantId: 1, player: { puuid: "me" } }],
    // Smite: the one role that needs no map
    participants: [{ participantId: 1, teamId: 100, championId: 64, spell1Id: 11, stats: { win: true } }],
});
/** The same with the four teammates the list leaves out. */
const inFull = (gameId: number, smiteToo = false): LcuGame => {
    const listed = game(gameId);
    const mates = [2, 3, 4, 5].map((participantId) => ({
        participantId, teamId: 100, championId: 20 + participantId,
        spell1Id: smiteToo && participantId === 2 ? 11 : 4,
    }));
    return { ...listed, participants: [...listed.participants!, ...mates] };
};
const all = Array.from({ length: 450 }, (_, i) => game(450 - i));
const yes = () => true;

const HOUR = 3600 * 1000;
let clock = 1_800_000_000_000;
const refused = () => new Error("LCU returned 400 Bad Request: {}");

function setup(client: Partial<HistoryClient> = {}, saved = EMPTY_HISTORY) {
    let history: PersonalHistory = saved;
    const asked: number[] = [];
    const read: number[] = [];
    const sync = createHistorySync({
        client: {
            list: async (_, from, to) => (asked.push(from), all.slice(from, to + 1)),
            mastery: async () => [{ championId: 64, championPoints: 9000 }],
            account: async () => "me",
            game: async (id) => (read.push(id), inFull(id)),
            timeline: async () => null,
            ...client,
        },
        history: () => history,
        update: (_, change) => void (history = change(history)),
        pause: async () => {},
        now: () => clock,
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

    it("takes Smite for the jungle only once the whole team is seen", async () => {
        const { sync, history } = setup({ game: async (id) => inFull(id, id === 450) });
        await sync("me", yes, () => false);
        expect(history().games.every((g) => g.role === undefined)).toBe(true);
        await sync("me", yes, yes);
        const [two, one] = history().games;
        expect([two.gameId, two.role, one.role]).toEqual([450, undefined, 1]);
    });

    it("does not take the same page again for the end", async () => {
        // The real client: the same games whatever the index asked for
        let calls = 0;
        const { sync, history } = setup({ list: async () => (calls++, all.slice(0, 20)) });
        await sync("me", yes, yes);
        expect(calls).toBe(3);
        expect(history().games).toHaveLength(20);
        expect(history().complete).toBe("repeat");
        expect(history().syncedAt).toBeGreaterThan(0);
    });

    it("goes on after a page repeated by accident", async () => {
        let hiccup = true;
        const { sync, history } = setup({
            list: async (_, from, to) => {
                if (from === 200 && hiccup) return ((hiccup = false), all.slice(0, 200));
                return all.slice(from, to + 1);
            },
        });
        await sync("me", yes, yes);
        expect(history().games).toHaveLength(450);
        expect(history().complete).toBe("oldest");
    });

    it("gets older games from a client that stops repeating itself", async () => {
        let stuck = true;
        const { sync, history } = setup({
            list: async (_, from, to) => stuck ? all.slice(0, 200) : all.slice(from, to + 1),
        });
        await sync("me", yes, () => false);
        expect(history().complete).toBe("repeat");
        stuck = false;
        await sync("me", yes, () => false);
        expect(history().games).toHaveLength(450);
        expect(history().complete).toBe("oldest");
    });

    it("says when it stops because no more is kept", async () => {
        const many = Array.from({ length: MAX_HISTORY_GAMES + 500 }, (_, i) => game(9000 - i));
        const { sync, history } = setup({ list: async (_, from, to) => many.slice(from, to + 1) });
        await sync("me", yes, () => false);
        expect(history().games).toHaveLength(MAX_HISTORY_GAMES);
        expect(history().complete).toBe("full");
        // ARAM games take no place
        const mixed = many.map((g, i) => (i % 2 ? { ...g, queueId: 450 } : g));
        const other = setup({ list: async (_, from, to) => mixed.slice(from, to + 1) });
        await other.sync("me", yes, () => false);
        expect(other.history().games).toHaveLength(many.length / 2);
        expect(other.history().complete).toBe("oldest");
    });

    it("counts a game first unreadable, then read, only as kept", async () => {
        let broken = true;
        const { sync, history } = setup({
            list: async (_, from, to) => all.slice(0, 3).slice(from, to + 1)
                .map((g) => (broken && g.gameId === 449 ? { ...g, participants: [] } : g)),
        });
        await sync("me", yes, () => false);
        expect(history().skipped).toEqual({ 449: "unreadable" });
        broken = false;
        await sync("me", yes, () => false);
        expect(history().games.map((g) => g.gameId)).toEqual([450, 449, 448]);
        expect(history().skipped).toEqual({});
    });

    it("keeps the first pages if the client refuses to go further", async () => {
        const { sync, history } = setup({
            list: async (_, from) => {
                if (from) throw refused();
                return all.slice(0, 200);
            },
        });
        await sync("me", yes, () => false);
        expect(history().games).toHaveLength(200);
        expect(history().syncedAt).toBeGreaterThan(0);
        expect(history().complete).toBe("limit");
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
        await expect(silent.sync("me", yes, yes)).rejects.toThrow();
        expect(tries).toBe(3);
        expect(silent.history().games.some((g) => g.roleRead)).toBe(false);
    });

    it("gets all 450 games after a page that failed once", async () => {
        let down = true;
        const list: HistoryClient["list"] = async (_, from, to) => {
            if (from && down) throw new Error("LCU returned 503 Service Unavailable");
            return all.slice(from, to + 1);
        };
        const first = setup({ list });
        await expect(first.sync("me", yes, yes)).rejects.toThrow("503");
        expect(first.history().games).toHaveLength(200);
        expect(first.history().complete).toBeUndefined();
        expect(first.history().failedAt).toBe(clock);
        expect(first.history().syncedAt).toBeUndefined();
        // The rest was still read
        expect(first.history().mastery).toEqual({ 64: 9000 });
        expect(first.history().games.every((g) => g.roleRead)).toBe(true);

        // The app restarts in between, from what was saved
        const saved = parseHistory(JSON.parse(JSON.stringify(first.history()))).history;
        down = false;
        const next = setup({ list }, saved);
        await next.sync("me", yes, yes);
        const ids = next.history().games.map((g) => g.gameId);
        expect(ids).toHaveLength(450);
        expect(new Set(ids).size).toBe(450);
        expect(next.history().complete).toBe("oldest");
        expect(next.history().failedAt).toBeUndefined();
        // Only the roles that were missing
        expect(next.read).toHaveLength(250);
    });

    it("does not leave a gap behind new games when a later page fails", async () => {
        const { sync, history } = setup({
            list: async (_, from, to) => {
                if (from === 200 && fail) throw new Error("timeout");
                return known.slice(from, to + 1);
            },
        });
        let known = all.slice(400);
        let fail = false;
        await sync("me", yes, yes);
        expect(history()).toMatchObject({ complete: "oldest" });
        known = all;
        fail = true;
        await expect(sync("me", yes, yes)).rejects.toThrow("timeout");
        expect(history().complete).toBeUndefined();
        fail = false;
        await sync("me", yes, yes);
        expect(history().games).toHaveLength(450);
    });

    it("asks a failing page again, and takes no answer for a failure", async () => {
        let calls = 0;
        const flaky = setup({
            list: async (_, from, to) => {
                if (from === 200 && calls++ < 2) return undefined;
                return all.slice(from, to + 1);
            },
        });
        await flaky.sync("me", yes, yes);
        expect(flaky.history()).toMatchObject({ complete: "oldest" });
        expect(flaky.history().games).toHaveLength(450);

        const loading = setup({ list: async () => [] });
        await loading.sync("me", yes, yes);
        expect(loading.history().complete).toBeUndefined();
    });

    it("completes a history an earlier version cut short", async () => {
        const { sync, history } = setup({}, {
            games: all.slice(0, 200).map((g) => ({
                gameId: g.gameId!, championKey: "64", playedAt: g.gameCreation!,
                queueId: 420, win: true,
            })),
            mastery: {}, syncedAt: clock,
        });
        await sync("me", yes, yes);
        expect(history().games).toHaveLength(450);
    });

    it("asks past a refusal once per start, and rereads it all in a while", async () => {
        let open = false;
        const list: HistoryClient["list"] = async (_, from, to) => {
            if (from && !open) throw refused();
            return all.slice(from, to + 1);
        };
        const first = setup({ list });
        await first.sync("me", yes, yes);
        open = true;
        await first.sync("me", yes, yes);
        expect(first.history().games).toHaveLength(200);
        const restarted = setup({ list }, first.history());
        await restarted.sync("me", yes, yes);
        expect(restarted.history().games).toHaveLength(450);
        clock += 8 * 24 * HOUR;
        const later = setup({}, restarted.history());
        await later.sync("me", yes, yes);
        expect(later.asked.length).toBeGreaterThan(1);
    });

    it("gets a role after an error or a game missing for a while", async () => {
        let answer: () => unknown = () => { throw new Error("busy"); };
        const { sync, history } = setup({
            list: async () => all.slice(0, 1),
            game: async () => answer() as LcuGame | null,
        });
        const role = () => history().games[0];
        await sync("me", yes, yes);
        expect(role().roleRead).toBeUndefined();
        answer = () => null;
        await sync("me", yes, yes);
        expect(role()).toMatchObject({ roleRead: false, tries: 1 });
        answer = () => inFull(450);
        // Not at every return to the menu
        await sync("me", yes, yes);
        expect(role().tries).toBe(1);
        clock += 7 * HOUR;
        await sync("me", yes, yes);
        expect(role()).toMatchObject({ roleRead: true, role: 1 });
    });

    it("stops asking for a game that never comes", async () => {
        let calls = 0;
        const { sync } = setup({
            list: async () => all.slice(0, 1), game: async () => (calls++, null),
        });
        for (let i = 0; i < 9; i++, clock += 7 * HOUR) await sync("me", yes, yes);
        expect(calls).toBe(5);
    });

    it("tells why listed games do not count", async () => {
        const { sync, history } = setup({
            list: async () => [
                game(4), { ...game(3), queueId: 450 }, { ...game(2), gameDuration: 100 },
                { ...game(1), participants: [] },
            ],
        });
        await sync("me", yes, yes);
        expect(history().games).toHaveLength(1);
        expect(history().skipped).toEqual({ 3: "queue", 2: "remake", 1: "unreadable" });
    });
});
