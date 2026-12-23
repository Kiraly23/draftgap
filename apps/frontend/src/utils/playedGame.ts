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
    type Waiting = {
        since: number;
        askedAt: number;
        /** A history had it: worth reading in the end, timeline or not. */
        listed: boolean;
    };
    const waiting = new Map<number, Waiting>();

    return {
        /** The game on now, at each step of one. */
        playing(gameId: number) {
            waiting.set(gameId, { since: now(), askedAt: 0, listed: false });
        },
        /**
         * A game read from a history without its timeline yet, maybe one
         * played while the app was closed. Asking twice changes nothing.
         */
        awaiting(gameId: number) {
            const game = waiting.get(gameId);
            if (game) game.listed = true;
            else {
                waiting.set(gameId, {
                    since: now(),
                    askedAt: now(),
                    listed: true,
                });
            }
        },
        /** At each step in the menu. */
        async check(active: () => boolean) {
            for (const [gameId, game] of [...waiting]) {
                if (now() - game.askedAt < RETRY_MS) continue;
                if (now() - game.since > GIVE_UP_MS) {
                    waiting.delete(gameId);
                    // Its timeline never came: what there is will do
                    if (game.listed) options.found(gameId);
                    continue;
                }
                game.askedAt = now();
                const state = await options.read(gameId, game.listed);
                if (!active()) return;
                if (waiting.get(gameId) !== game) continue;
                if (state !== "missing") game.listed = true;
                if (state !== "complete") continue;
                waiting.delete(gameId);
                options.found(gameId);
            }
        },
    };
}
