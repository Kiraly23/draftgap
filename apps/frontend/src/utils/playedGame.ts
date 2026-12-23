import { TIMELINE_WAIT_MS } from "@draftgap/core/src/focus/lcu-games";

/** How often the history is asked for the game that just ended. */
const RETRY_MS = 5_000;
/**
 * Some games never get there (practice tool, some custom games). Longer than
 * the readers wait for a timeline, whose count starts at the game's real end:
 * told sooner, they would leave the game out again.
 */
export const GIVE_UP_MS = TIMELINE_WAIT_MS + 2 * 60_000;

/**
 * Tells when the game just played has reached the client's history. The
 * client is back in the menu while its stats screen is still on, and the
 * game is often not in the history yet: read then, it would be missing until
 * the next draft.
 */
export function createPlayedGameWatcher(options: {
    /**
     * Whether the history has the game, and all there is to read about it.
     * `listed`: a history had it already, maybe another player's.
     */
    read: (
        gameId: number,
        listed: boolean,
    ) => Promise<"missing" | "partial" | "complete">;
    found: (gameId: number) => void;
    now?: () => number;
}) {
    const now = options.now ?? Date.now;
    let waiting:
        | {
              gameId: number;
              since: number;
              askedAt: number;
              listed: boolean;
              partial?: boolean;
          }
        | undefined;

    return {
        /** The game on now, at each step of one. */
        playing(gameId: number) {
            waiting = { gameId, since: now(), askedAt: 0, listed: false };
        },
        /**
         * A game read from a history without its timeline yet, maybe one
         * played while the app was closed. One at a time: another one is
         * asked for again by the sync that follows.
         */
        awaiting(gameId: number) {
            waiting ??= { gameId, since: now(), askedAt: now(), listed: true };
        },
        /** At each step in the menu. */
        async check(active: () => boolean) {
            const game = waiting;
            if (!game || now() - game.askedAt < RETRY_MS) return;
            if (now() - game.since > GIVE_UP_MS) {
                waiting = undefined;
                // Its timeline never came: what there is will do
                if (game.partial || game.listed) options.found(game.gameId);
                return;
            }
            game.askedAt = now();
            const state = await options.read(game.gameId, game.listed);
            if (!active() || waiting !== game) return;
            game.partial = state === "partial";
            if (state !== "complete") return;
            waiting = undefined;
            options.found(game.gameId);
        },
    };
}
