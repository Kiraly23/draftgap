import { describe, expect, it } from "bun:test";
import type { HistoryGame, PersonalHistory } from "@draftgap/core/src/draft/personal-history";
import { describeHistory, reportText } from "./diagnostic";

const game = (gameId: number, options: Partial<HistoryGame> = {}): HistoryGame => ({
    gameId, championKey: "22", role: 3, playedAt: 1_800_000_000_000 - gameId, queueId: 420, win: true, ...options,
});
const history: PersonalHistory = {
    games: [game(1), game(2, { queueId: 440, role: 1 }), game(3, { role: undefined })],
    mastery: {},
    skipped: { 4: "queue", 5: "queue", 6: "remake" },
};
const use = { used: 1, unused: { queue: 1, waiting: 0, role: 1, strength: 0 } };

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

    it("goes to text, statistics loaded or not", () => {
        expect(reportText(describeHistory(history, undefined))).toContain("pas encore chargées");
        expect(reportText(describeHistory({ games: [], mastery: {} }, use))).toContain("aucune");
    });
});
