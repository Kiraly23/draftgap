import { describe, expect, it } from "bun:test";
import { getPriorGames, resolvePublishedPriorGames } from "../risk/risk-level";
import type { LcuGame } from "../focus/lcu-games";
import { defaultChampionRoleData } from "../models/dataset/ChampionRoleData";
import type { ChampionData } from "../models/dataset/ChampionData";
import type { Dataset } from "../models/dataset/Dataset";
import { Role, ROLES } from "../models/Role";
import {
    buildPersonalStats,
    HistoryGame,
    knowsRole,
    MAX_HISTORY_GAMES,
    mergeHistory,
    parseHistory,
    readHistoryGame,
    readHistoryRole,
} from "./personal-history";

const NOW = 1_800_000_000_000;
const game = (gameId: number, options: Partial<HistoryGame> = {}): HistoryGame => ({
    gameId,
    championKey: "1",
    role: Role.Bottom,
    playedAt: NOW - gameId,
    queueId: 420,
    win: gameId % 2 === 0,
    ...options,
});

const listed = (options: Partial<LcuGame> = {}): LcuGame => ({
    gameId: 7,
    gameCreation: 1000,
    gameDuration: 1800,
    gameVersion: "16.24.812.1234",
    queueId: 440,
    participantIdentities: [{ participantId: 3, player: { puuid: "me" } }],
    participants: [
        { participantId: 3, championId: 22, stats: { win: true }, timeline: { lane: "TOP" } },
    ],
    ...options,
});

describe("reading the client's history", () => {
    it("keeps the champion, date, patch, queue and result", () => {
        expect(readHistoryGame(listed(), "me")).toEqual({
            gameId: 7, championKey: "22", playedAt: 1000, patch: "16.24",
            queueId: 440, win: true,
        });
        expect(readHistoryGame(listed({ gameVersion: undefined }), "me")?.patch).toBeUndefined();
    });

    it("leaves out another account's games, remakes, other modes and holes", () => {
        expect(readHistoryGame(listed(), "someone else")).toBeUndefined();
        for (const broken of [
            { gameDuration: 200 }, { queueId: 450 }, { queueId: undefined },
            { gameId: undefined }, { gameCreation: undefined }, { participants: [] },
            { participants: [{ participantId: 3, championId: 22 }] },
        ])
            expect(readHistoryGame(listed(broken), "me")).toBeUndefined();
    });

    it("does not trust the client's lane label", () => {
        expect(readHistoryRole(listed(), undefined, "me")).toBeUndefined();
        const smite = listed();
        smite.participants![0].spell1Id = 11;
        expect(readHistoryRole(smite, undefined, "me")).toBe(Role.Jungle);
        expect(readHistoryGame(smite, "me")?.role).toBe(Role.Jungle);
        const labelled = listed();
        labelled.participants![0].timeline = { lane: "JUNGLE", role: "NONE" };
        expect(readHistoryGame(labelled, "me")?.role).toBeUndefined();
    });
});

describe("keeping the history", () => {
    it("counts a game once and keeps the role already read", () => {
        const merged = mergeHistory(
            [game(1, { role: Role.Support, roleRead: true })],
            [game(1, { role: undefined, patch: "16.24" }), game(2), game(2)],
        );
        expect(merged.map((g) => g.gameId)).toEqual([1, 2]);
        expect(merged[0]).toMatchObject({ role: Role.Support, roleRead: true, patch: "16.24" });
    });

    it("drops the oldest games past the limit", () => {
        const games = Array.from({ length: MAX_HISTORY_GAMES + 5 }, (_, i) => game(i + 1));
        const kept = mergeHistory(games.slice(0, 10), games);
        expect(kept).toHaveLength(MAX_HISTORY_GAMES);
        expect(kept[0].gameId).toBe(1);
    });

    it("saves what can be saved from a damaged file", () => {
        const { history, damaged } = parseHistory({
            games: [game(1), null, { ...game(2), role: 9 }, { gameId: "x" }, game(1), game(3)],
            mastery: { 1: 5000, 2: "many", 3: -4 },
            syncedAt: "yesterday",
        });
        expect(damaged).toBe(true);
        expect(history.games.map((g) => g.gameId)).toEqual([1, 3]);
        expect(history.mastery).toEqual({ 1: 5000 });
        expect(history.syncedAt).toBeUndefined();
        expect(parseHistory({ games: [game(1)], mastery: {} }).damaged).toBe(false);
        expect(parseHistory({}).damaged).toBe(true);
        for (const nothing of [null, [], "text", 4])
            expect(() => parseHistory(nothing)).toThrow();
    });
});

describe("what the draft uses", () => {
    const champion = (key: string, games: Partial<Record<Role, number>>) => {
        const statsByRole = {} as ChampionData["statsByRole"];
        for (const role of ROLES)
            statsByRole[role] = {
                ...defaultChampionRoleData(),
                games: games[role] ?? 0,
                wins: (games[role] ?? 0) / 2,
            };
        return { key, id: key, name: key, i18n: {}, statsByRole };
    };
    const dataset = {
        championData: {
            1: champion("1", { [Role.Bottom]: 9000, [Role.Middle]: 3000 }),
            2: champion("2", { [Role.Middle]: 9000, [Role.Bottom]: 100 }),
        },
    } as unknown as Dataset;
    const data = { patch: dataset, month: dataset, priors: getPriorGames("medium", resolvePublishedPriorGames(undefined)) };
    const build = (games: HistoryGame[], queues: any = ["solo"], mastery = {}) =>
        buildPersonalStats(data, { games, mastery }, queues, NOW);

    it("does not mix queues unless asked", () => {
        const games = [game(1), game(2, { queueId: 440 }), game(3, { queueId: 400 })];
        expect(build(games).edges["1:3"].games).toBe(1);
        expect(build(games, ["solo", "flex"]).edges["1:3"].games).toBe(2);
        expect(build(games, ["solo", "flex", "normal"]).edges["1:3"].games).toBe(3);
        expect(build(games, []).edges).toEqual({});
        // Having played is not a result: every queue counts
        expect(build(games).practice["1:3"]).toBe(3000);
    });

    it("uses a role once read, and a strength once measured", () => {
        expect(build([game(1, { role: undefined })])).toEqual({ edges: {}, practice: {} });
        expect(build([game(1, { championKey: "2" })]).edges).toEqual({});
        expect(build([game(1, { championKey: "gone" })]).edges).toEqual({});
    });

    it("keeps a champion's roles apart", () => {
        const { edges, practice } = build([
            ...Array.from({ length: 40 }, (_, i) => game(i + 1, { win: true })),
            ...Array.from({ length: 40 }, (_, i) =>
                game(i + 100, { win: false, role: Role.Middle })),
        ], ["solo"], { 1: 60_000 });
        expect(edges["1:3"].rating).toBeGreaterThan(0);
        expect(edges["1:2"].rating).toBeLessThan(0);
        // Points go to the champion's main role
        expect(practice).toEqual({ "1:3": 60_000, "1:2": 40_000 });
    });

    it("knows whether it has anything to say about a role", () => {
        const stats = build([game(1)], ["solo"], { 2: 500 });
        expect(knowsRole(stats, Role.Bottom)).toBe(true);
        expect(knowsRole(stats, Role.Middle)).toBe(true);
        expect(knowsRole(stats, Role.Top)).toBe(false);
        expect(knowsRole(build([]), Role.Bottom)).toBe(false);
    });
});
