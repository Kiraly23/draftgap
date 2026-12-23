/** In the menu, how often the account logged in is asked again. */
const REFRESH_MS = 15_000;

/**
 * Follows which account the client is logged in on. It is read when unknown,
 * now and then in the menu, and always on entering a draft or a game: an
 * account changed with no error seen would otherwise be taken for the last.
 */
export function createAccountTracker<T>(options: {
    read: () => Promise<T | null>;
    /** Given the account, or nothing when no one is logged in. */
    apply: (account: T | undefined) => void;
    now?: () => number;
}) {
    const now = options.now ?? Date.now;
    let known = false;
    let readAt = 0;

    async function refresh(active: () => boolean) {
        const account = await options.read();
        if (!active()) return;
        readAt = now();
        known = !!account;
        options.apply(account ?? undefined);
    }

    return {
        /** At the start of each step. Returns whether the account was read. */
        async check(inMenu: boolean, active: () => boolean) {
            if (known && !(inMenu && now() - readAt > REFRESH_MS)) return false;
            await refresh(active);
            return true;
        },
        /** On entering a draft or a game. */
        enter: refresh,
        /** The client is gone: the next step reads the account again. */
        forget() {
            known = false;
            options.apply(undefined);
        },
    };
}
