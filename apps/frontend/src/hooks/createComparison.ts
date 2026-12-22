import { createEffect, createMemo, createSignal, on } from "solid-js";

export type DraftMode = "table" | "express" | "compare";

type Options = {
    /** Whose pick is on screen: the comparison only makes sense for it. */
    slot: () => readonly unknown[];
    search: () => string;
    expressMode: () => boolean;
};

/**
 * The two champions being compared, and the view that follows from them. A
 * search temporarily shows the table: the keys are kept meanwhile, so clearing
 * it restores the pair against the latest legal pool.
 */
export function createComparison(options: Options) {
    const [compared, setCompared] = createSignal<[string?, string?]>();
    const visibleMode = (): DraftMode => {
        if (options.search()) return "table";
        if (compared()) return "compare";
        return options.expressMode() ? "express" : "table";
    };

    // Compared by value: the role is read through the whole duo, which is
    // replaced by a mere rename
    const slot = createMemo(options.slot, undefined, {
        equals: (a, b) =>
            a.length === b.length && a.every((value, i) => value === b[i]),
    });
    createEffect(
        on(slot, () => setCompared(undefined), { defer: true }),
    );

    return { compared, setCompared, visibleMode };
}
