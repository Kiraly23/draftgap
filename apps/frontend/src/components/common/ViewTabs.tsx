import { For } from "solid-js";
import { cn } from "../../utils/style";

type Props<T> = {
    tabs: readonly {
        value: T;
        label: string;
    }[];
    selected: T;
    onChange: (tab: T) => void;
    class?: string;
    equals?: (a: T, b: T) => boolean;
};

export const ViewTabs = <T,>(props: Props<T>) => {
    return (
        <div class={cn("bg-bg w-full border-b border-line", props.class)}>
            <For each={props.tabs}>
                {(tab) => (
                    <button
                        class={cn(
                            "px-3 py-2.5 text-[13px] font-medium text-ink-2 transition-colors hover:text-ink",
                            {
                                "text-ink hover:text-ink shadow-[inset_0_-2px_0_var(--color-ink)]":
                                    props.equals
                                        ? props.equals(
                                              tab.value,
                                              props.selected,
                                          )
                                        : tab.value === props.selected,
                            },
                        )}
                        onClick={() => props.onChange(tab.value)}
                    >
                        {tab.label}
                    </button>
                )}
            </For>
        </div>
    );
};
