import { JSX } from "solid-js";

export type SuggestionReasonLine = {
    label: string;
    /** Contribution in winrate points; positive helps. */
    points: number;
};

/**
 * Why a suggestion scores what it does.
 *
 * The rating collapses a champion term and one term per pairing into a single
 * number, so a pick carried by a counter and one that is simply a strong
 * champion look identical. Showing the terms tells them apart — and the matchup
 * knowledge outlasts the draft, which the winrate alone never teaches.
 *
 * A plain function rather than a component, and deliberately so: the tooltip
 * directive evaluates its content lazily, inside a mouseenter handler and so
 * outside any owner, where `useContext` finds nothing and a reactive primitive
 * would never be disposed. The caller resolves everything while it still can
 * and passes plain strings; this only assembles them.
 */
export function suggestionReasons(
    reasons: SuggestionReasonLine[],
    /** Quieter lines under the terms: tier, sample size, uncertainty. */
    notes: string[] = [],
): JSX.Element {
    if (reasons.length === 0 && notes.length === 0)
        return <span>Pas de détail</span>;

    return (
        <div class="flex flex-col gap-0.5 text-left">
            {/* Not <For />: the list is built once per hover and never
                changes, and a reactive primitive created here would have no
                owner to dispose it. */}
            {/* eslint-disable-next-line solid/prefer-for */}
            {reasons.map((reason) => (
                <div class="flex justify-between gap-4 whitespace-nowrap">
                    <span>{reason.label}</span>
                    <span
                        classList={{
                            "text-winrate-good": reason.points > 0,
                            "text-winrate-shiggo": reason.points < 0,
                        }}
                    >
                        {reason.points >= 0 ? "+" : "−"}
                        {Math.abs(reason.points).toFixed(2)}
                    </span>
                </div>
            ))}
            {notes.length > 0 && (
                <div class="mt-1.5 pt-1.5 border-t border-line flex flex-col gap-0.5 text-ink-3">
                    {/* eslint-disable-next-line solid/prefer-for */}
                    {notes.map((note) => (
                        <span class="whitespace-nowrap">{note}</span>
                    ))}
                </div>
            )}
        </div>
    );
}
