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
 * Deliberately free of context hooks and reactive primitives: the tooltip
 * directive evaluates its content lazily, inside a mouseenter handler and so
 * outside any owner, where `useContext` finds nothing. The caller resolves
 * everything while it still can and passes plain strings.
 */
export function SuggestionReasons(props: { reasons: SuggestionReasonLine[] }) {
    if (props.reasons.length === 0) return <span>Pas de détail</span>;

    return (
        <div class="flex flex-col gap-0.5 text-left">
            {props.reasons.map((reason) => (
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
        </div>
    );
}
