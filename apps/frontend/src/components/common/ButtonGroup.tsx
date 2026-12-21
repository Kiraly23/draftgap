import { For, JSX, mergeProps, splitProps } from "solid-js";
import { cn } from "../../utils/style";

export type ButtonGroupOption<T> = {
    label: JSX.Element;
    value: T;
};

interface Props<T> {
    options: readonly ButtonGroupOption<T>[];
    selected: T;
    onChange: (value: T) => void;
    size?: "sm" | "md";
}

export function ButtonGroup<T>(
    _props: Props<T> & Omit<JSX.HTMLAttributes<HTMLDivElement>, "onChange">,
) {
    const mergedProps = mergeProps({ size: "md" }, _props);
    const [props, externalProps] = splitProps(mergedProps, [
        "options",
        "selected",
        "onChange",
        "size",
    ]);
    return (
        <div
            {...externalProps}
            class={cn("isolate inline-flex rounded-md", externalProps.class)}
        >
            <For each={props.options}>
                {(option, i) => (
                    <button
                        type="button"
                        class={cn(
                            "leading-4 relative inline-flex items-center border text-[13px] text-ink-2 border-line bg-surface px-3 font-medium hover:bg-raised hover:text-ink focus:z-10 py-2 transition-colors duration-150",
                            {
                                "rounded-r-md":
                                    i() === props.options.length - 1,
                                "rounded-l-md": i() === 0,
                                "-ml-px": i() !== 0,
                                "text-ink bg-raised":
                                    props.selected === option.value,
                                "py-1.5": props.size === "sm",
                            },
                        )}
                        onClick={() => props.onChange(option.value)}
                    >
                        {option.label}
                    </button>
                )}
            </For>
        </div>
    );
}
