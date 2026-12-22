/** How often the history is asked for the game that just ended. */
const RETRY_MS = 5_000;
/** Some games never get there (practice tool, some custom games). */
const GIVE_UP_MS = 10 * 60_000;

/**
 * Tells when the game just played has reached the client's history. The
 * client is back in the menu while its stats screen is still on, and the
 * game is often not in the history yet: read then, it would be missing until
 * the next draft.
 */
export function createPlayedGameWatcher(options: {
    /** Whether the history has the game, and all there is to read about it. */
    read: (gameId: number) => Promise<"missing" | "partial" | "complete">;
    found: (gameId: number) => void;
    now?: () => number;
}) {
    const now = options.now ?? Date.now;
    let waiting:
        | { gameId: number; since: number; askedAt: number; partial?: boolean }
        | undefined;

    return {
        /** The game on now, at each step of one. */
        playing(gameId: number) {
            waiting = { gameId, since: now(), askedAt: 0 };
        },
        /** At each step in the menu. */
        async check(active: () => boolean) {
            const game = waiting;
            if (!game || now() - game.askedAt < RETRY_MS) return;
            if (now() - game.since > GIVE_UP_MS) {
                waiting = undefined;
                // Its timeline never came: what there is will do
                if (game.partial) options.found(game.gameId);
                return;
            }
            game.askedAt = now();
            const state = await options.read(game.gameId);
            if (!active() || waiting !== game) return;
            game.partial = state === "partial";
            if (state !== "complete") return;
            waiting = undefined;
            options.found(game.gameId);
        },
    };
}
