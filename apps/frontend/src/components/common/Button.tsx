import { VariantProps, cva } from "class-variance-authority";
import { JSX, splitProps } from "solid-js";
import { cn } from "../../utils/style";

export const buttonVariants = cva(
    "inline-flex items-center gap-1.5 font-medium rounded-md transition-colors duration-150",
    {
        variants: {
            variant: {
                primary: "bg-ink text-bg hover:bg-white",
                secondary:
                    "text-ink-2 border border-line bg-surface hover:bg-raised hover:text-ink",
                transparent:
                    "text-ink-2 hover:bg-raised hover:text-ink disabled:pointer-events-none",
            },
            size: {
                default: "px-3 py-1.5 text-[13px]",
            },
        },
        defaultVariants: {
            variant: "primary",
            size: "default",
        },
    },
);

type Props = JSX.ButtonHTMLAttributes<HTMLButtonElement> &
    VariantProps<typeof buttonVariants>;

export function Button(props: Props) {
    const [local, other] = splitProps(props, ["children", "variant", "size"]);

    return (
        <button {...other} class={cn(buttonVariants(local), props.class)}>
            {local.children}
        </button>
    );
}
