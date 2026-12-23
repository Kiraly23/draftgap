import { Accessor, createEffect, untrack } from "solid-js";
import type { PersonalHistory } from "@draftgap/core/src/draft/personal-history";
import type { FocusGame } from "@draftgap/core/src/focus/mastery";
import { createAccountStore } from "./accountStore";
import { asRecord } from "./storage";

/**
 * The focus games found so far, by game id.
 *
 * Only games that count are kept. A verdict that a game is not the focus —
 * another role, say — depends on how positions are read, and was wrong while
 * the client's own labels were trusted; kept on disk, it would never be
 * revisited. They are remembered for the session only.
 */
type FocusGameLog = Record<string, FocusGame>;

/** Earlier versions also stored rejected games, as null: drop them. */
const parseGameLog = (value: unknown): FocusGameLog =>
    Object.fromEntries(
        Object.entries(asRecord<FocusGame | null>(value)).filter(
            (entry): entry is [string, FocusGame] => entry[1] !== null,
        ),
    );

/**
 * Games logged before accounts were told apart that this account did play:
 * its own history has them, on the same champion and with the same result.
 */
function provenGames(
    unclaimed: FocusGameLog,
    history: { gameId: number; championKey: string; win: boolean }[],
) {
    const mine = new Map(history.map((g) => [g.gameId, g]));
    return Object.fromEntries(
        Object.entries(unclaimed).filter(([, game]) => {
            const own = mine.get(game.gameId);
            return (
                own?.championKey === game.championKey && own.win === game.win
            );
        }),
    );
}

/** The focus games of the current account. */
export function createFocusLog(
    account: Accessor<string | undefined>,
    history: Accessor<PersonalHistory>,
) {
    const logs = createAccountStore<FocusGameLog>({
        key: "draftgap-focus-games",
        account,
        parse: parseGameLog,
        empty: () => ({}),
    });
    createEffect(() => {
        const found = provenGames(logs.unclaimed(), history().games);
        const log = untrack(logs.value);
        if (Object.keys(found).some((id) => !log[id]))
            logs.update((log) => ({ ...found, ...log }));
    });
    return { gameLog: logs.value, updateLog: logs.update };
}
