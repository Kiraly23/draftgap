import { Component, ComponentProps, JSX, splitProps } from "solid-js";
import { cn } from "../../utils/style";

type Props = {
    children: JSX.Element;
};

export const Panel: Component<Props & ComponentProps<"div">> = (props) => {
    const [local, other] = splitProps(props, ["children", "class"]);
    return (
        <div
            {...other}
            class={cn(
                "rounded-md bg-surface border border-line p-4",
                local.class,
            )}
        >
            {local.children}
        </div>
    );
};

export const PanelHeader: Component<Props> = (props) => {
    return (
        <h2 class="mb-3 text-[14px] font-semibold leading-none text-ink">
            {props.children}
        </h2>
    );
};
