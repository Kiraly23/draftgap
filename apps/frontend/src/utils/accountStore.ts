import { Accessor, createMemo, createSignal, untrack } from "solid-js";
import { readStored, writeStored } from "./storage";

/**
 * Something saved per League account, each under its own key: what is read is
 * always the current account's. `key` alone holds what was saved before
 * accounts were told apart, or while none is known. It is never written once
 * one is, and nobody gets it unasked: see `unclaimed`.
 */
export function createAccountStore<T>(options: {
    key: string;
    account: Accessor<string | undefined>;
    parse: (value: unknown, keepCopy: () => void) => T;
    empty: () => T;
    /** What goes on disk, when it is not the value itself. */
    save?: (value: T) => unknown;
}) {
    const { key, account, parse, empty, save = (value: T) => value } = options;
    const keyOf = (owner: string | undefined) =>
        owner ? `${key}-${owner}` : key;
    const read = (owner: string | undefined) =>
        readStored(keyOf(owner), parse, empty);

    const current = createMemo(() => {
        const owner = account();
        const [value, setValue] = createSignal<T>(read(owner));
        return { owner, value, setValue };
    });
    /** Changes what `owner` has; ignored once another account is current. */
    function update(
        change: (value: T) => T,
        owner: string | undefined = untrack(account),
    ) {
        const store = untrack(current);
        if (owner !== store.owner) return;
        const next = change(untrack(store.value));
        store.setValue(() => next);
        writeStored(keyOf(owner), save(next));
    }

    return {
        value: () => current().value(),
        update,
        /** What no account can be given for sure. Read-only. */
        unclaimed: createMemo(() =>
            account() === undefined ? empty() : read(undefined),
        ),
    };
}
