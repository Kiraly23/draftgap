import { describe, expect, it } from "bun:test";
import type { HistoryGame, PersonalHistory } from "@draftgap/core/src/draft/personal-history";
import { describeChampions, describeHistory, describeTimings, percentile, reportText } from "./diagnostic";

const game = (gameId: number, options: Partial<HistoryGame> = {}): HistoryGame => ({
    gameId, championKey: "22", role: 3, playedAt: 1_800_000_000_000 - gameId, queueId: 420, win: true, ...options,
});
const history: PersonalHistory = {
    games: [game(1), game(2, { queueId: 440, role: 1 }), game(3, { role: undefined })],
    mastery: {},
    skipped: { 4: "queue", 5: "queue", 6: "remake" },
};
const use = { used: 1, unused: { queue: 1, waiting: 0, role: 1, strength: 0 }, byQueue: { "22:3": { solo: { games: 2, wins: 1 }, normal: { games: 1, wins: 1 } }, "22:1": { flex: { games: 9, wins: 9 } } } };

describe("the diagnostic", () => {
    it("accounts for every game the client listed", () => {
        const [read, used, split] = describeHistory(history, use);
        const rows = Object.fromEntries([...read.rows, ...used.rows]);
        expect(rows["Parties lues dans le client"]).toBe("6");
        expect(rows["Gardées (Faille de l'invocateur)"]).toBe("3");
        expect(rows["Écartées : autre mode (ARAM, Arena, perso…)"]).toBe("2");
        expect(rows["Liste"]).toContain("incomplète");
        expect(rows["Comptées dans ta performance"]).toBe("1");
        expect(rows["Comptées dans ta familiarité"]).toBe("2");
        expect(rows["Hors performance : file décochée"]).toBe("1");
        expect(split.rows.map(([label]) => label)).toEqual(["Solo/duo (2)", "Flex (1)", "Normales (0)"]);
    });

    it("tells the five ways a reading can stop apart", () => {
        const list = (options: Partial<PersonalHistory>) =>
            describeHistory({ ...history, ...options }, use)[0].rows.find(([label]) => label === "Liste")![1];
        const texts = [
            list({ complete: "oldest" }), list({ complete: "limit" }), list({ complete: "repeat" }),
            list({ complete: "full" }), list({ failedAt: 1_800_000_000_000 }),
        ];
        expect(new Set(texts).size).toBe(5);
        // Only one of them is said to be complete
        expect(texts.filter((t) => t.startsWith("complète"))).toHaveLength(1);
    });

    it("keeps what a champion gave in each queue apart", () => {
        expect(describeChampions(use, 3, () => "Ashe").rows).toEqual([
            ["Ashe, connu par 3 parties", "Solo/duo 1 V 1 D · Flex aucune · Normales 1 V 0 D"],
        ]);
        expect(describeChampions(use, 4, () => "Ashe").rows[0][1]).toBe("aucune");
    });

    it("gives a median and a 95th percentile only from enough measures", () => {
        const text = (count: number, watched = true) => describeTimings({
            pick: Array.from({ length: count }, (_, i) => ({ ms: i + 1, freeze: i === 1 ? 80 : 0, cause: "calcul" })),
        }, watched).rows.find(([label]) => label.startsWith("Pick"))![1];
        expect(text(0)).toBe("pas encore mesuré");
        expect(text(4)).toBe("le plus long 4 ms · blocage maximal 80 ms (calcul)");
        expect(text(5)).toContain("médiane 3 ms · le plus long 5 ms");
        expect(text(20)).toContain("médiane 10 ms · 95 % sous 19 ms");
        expect(text(5, false)).toContain("non mesurables");
        expect(percentile([7], 0.95)).toBe(7);
    });

    it("goes to text, statistics loaded or not", () => {
        expect(reportText(describeHistory(history, undefined))).toContain("pas encore chargées");
        expect(reportText(describeHistory({ games: [], mastery: {} }, use))).toContain("aucune");
    });
});
