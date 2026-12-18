import { Component, ComponentProps } from "solid-js";
import { JSX } from "solid-js/jsx-runtime";
import { Dynamic } from "solid-js/web";

type BadgeElement = "a" | "button" | "div" | "span";
type Props<T extends BadgeElement = BadgeElement> = {
    children: JSX.Element;
    theme: "primary" | "secondary";
    as?: T;
} & ComponentProps<T>;

export const Badge: Component<Props> = (props) => {
    const themeClass = () =>
        ({
            secondary: "bg-raised text-ink-2 border border-line",
            primary: "bg-ink text-bg font-semibold",
        })[props.theme];

    return (
        <Dynamic
            {...props}
            component={props.as ?? "span"}
            class={`inline-flex justify-center items-center rounded-md px-2 py-0.5 text-[12px] ${themeClass()} ${
                props.class
            }`}
        >
            {props.children}
        </Dynamic>
    );
};
