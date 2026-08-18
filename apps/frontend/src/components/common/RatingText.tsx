import { Component, Show } from "solid-js";
import { formatRating, getRatingClass } from "../../utils/rating";
import { Icon } from "solid-heroicons";
import { exclamationTriangle } from "solid-heroicons/solid-mini";
import { tooltip } from "../../directives/tooltip";
// eslint-disable-next-line
tooltip;

type Props = {
    rating: number;
    games?: number;
    /** Sampling noise, as a winrate fraction (0.014 renders as "± 1.4"). */
    stdError?: number;
};

export const RatingText: Component<Props> = (props) => {
    return (
        <span
            class={`relative ${getRatingClass(props.rating)}`}
            style={{
                "font-variant-numeric": "tabular-nums",
            }}
        >
            {formatRating(props.rating)}
            <Show when={props.stdError !== undefined && props.stdError > 0}>
                <span
                    class="text-neutral-500 text-[0.6em] ml-1 align-baseline"
                    // @ts-ignore
                    use:tooltip={{
                        content: `Ecart-type statistique: environ ${(props.stdError! * 100).toFixed(1)} points de winrate. Deux suggestions separees par moins que cela ne sont pas departageables.`,
                    }}
                >
                    ± {(props.stdError! * 100).toFixed(1)}
                </span>
            </Show>
            <Show when={props.games !== undefined && props.games < 1000}>
                <div
                    class="absolute -top-1 -right-6"
                    // @ts-ignore
                    use:tooltip={{
                        content:
                            "This winrate might not be accurate due to the small sample size of " +
                            Math.ceil(props.games!) +
                            " games",
                    }}
                >
                    <Icon
                        path={exclamationTriangle}
                        class="text-yellow-500 w-5 h-5"
                    />
                </div>
            </Show>
        </span>
    );
};
