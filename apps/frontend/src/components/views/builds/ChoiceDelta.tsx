import { ChoiceComparison } from "@draftgap/core/src/builds/compare";
import { ratingToWinrate } from "@draftgap/core/src/rating/ratings";
import { getRatingClass } from "../../../utils/rating";
import { cn } from "../../../utils/style";

/** A rating as winrate points away from 50%. */
export function ratingPoints(rating: number) {
    return (ratingToWinrate(rating) - 0.5) * 100;
}

/**
 * Sort key: a choice that stands clear of the reference by its gap, the
 * reference and the choices within its noise together at 0 (the table then
 * orders those by pickrate), choices without a comparison last.
 */
export function choiceSortValue(comparison: ChoiceComparison | undefined) {
    if (!comparison) return -Infinity;
    return comparison.isReference || comparison.tied ? 0 : comparison.delta;
}

/**
 * A choice against the most played one of its slot: "réf." for that one,
 * otherwise the gap in winrate points, grey when it is within the noise.
 */
export function ChoiceDelta(props: {
    comparison: ChoiceComparison | undefined;
    class?: string;
}) {
    const label = () => {
        const c = props.comparison;
        if (!c) return "–";
        if (c.isReference) return "réf.";
        const points = ratingPoints(c.delta);
        return `${points >= 0 ? "+" : "−"}${Math.abs(points).toFixed(1)}`;
    };

    const title = () => {
        const c = props.comparison;
        if (!c) return undefined;
        if (c.isReference) {
            return "Le choix le plus pris de ce bloc : la référence";
        }
        const noise = ratingPoints(c.stdError).toFixed(1);
        return c.tied
            ? `±${noise} pt : pas distinguable du choix le plus pris`
            : `±${noise} pt : écart au choix le plus pris au-delà du bruit`;
    };

    return (
        <span
            title={title()}
            class={cn(
                props.class,
                !props.comparison || props.comparison.isReference
                    ? "text-neutral-300"
                    : props.comparison.tied
                      ? "text-neutral-500"
                      : getRatingClass(props.comparison.delta, true),
            )}
        >
            {label()}
        </span>
    );
}
