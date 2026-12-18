import { ComponentProps } from "solid-js";
import { Switch as SwitchPrimitives } from "@kobalte/core";
import { cn } from "../../utils/style";

export function Switch(props: ComponentProps<typeof SwitchPrimitives.Root>) {
    return (
        <SwitchPrimitives.Root
            {...props}
            class={cn(
                "relative inline-flex h-5 w-9 bg-neutral-700 shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out hover:bg-neutral-600",
                // Focus lands on the hidden input: show it on the pill
                "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-white has-[:focus-visible]:ring-offset-2 has-[:focus-visible]:ring-offset-bg",
                {
                    "bg-ink hover:bg-ink": props.checked,
                },
                props.class,
            )}
        >
            <SwitchPrimitives.Input />
            <SwitchPrimitives.Control class="w-full">
                <SwitchPrimitives.Thumb
                    aria-hidden="true"
                    class={cn(
                        "pointer-events-none inline-block h-4 w-4 transform rounded-full bg-ink-2 ring-0 transition duration-200 ease-in-out",
                        {
                            "translate-x-4 bg-bg": props.checked,
                            "translate-x-0": !props.checked,
                        },
                    )}
                />
            </SwitchPrimitives.Control>
        </SwitchPrimitives.Root>
    );
}
