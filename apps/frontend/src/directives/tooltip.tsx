import { Placement } from "@popperjs/core";
import { Accessor, JSX, onCleanup, onMount } from "solid-js";
import { useTooltip } from "../contexts/TooltipContext";

type HelpPopoverParams = {
    content: JSX.Element;
    placement?: Placement;
    delay?: number;
};

export function tooltip(
    el: HTMLElement,
    accessor: Accessor<HelpPopoverParams>,
) {
    const {
        setPopoverContent,
        setPopoverPlacement,
        setPopoverTarget,
        setPopoverVisible,
    } = useTooltip();

    let timeout: NodeJS.Timeout | undefined;

    // Hover, or keyboard focus for what can take it
    const onHover = () => {
        const { content, placement, delay } = accessor();

        timeout = setTimeout(() => {
            setPopoverContent(content);
            setPopoverPlacement(placement ?? "top");
            setPopoverTarget(el);
            setPopoverVisible(true);
        }, delay ?? 300);
    };

    const onHoverLeave = () => {
        setPopoverVisible(false);
        clearTimeout(timeout);
    };

    onMount(() => {
        el.addEventListener("mouseleave", onHoverLeave);
        el.addEventListener("mouseenter", onHover);
        el.addEventListener("focus", onHover);
        el.addEventListener("blur", onHoverLeave);
    });

    onCleanup(() => {
        el.removeEventListener("mouseleave", onHoverLeave);
        el.removeEventListener("mouseenter", onHover);
        el.removeEventListener("focus", onHover);
        el.removeEventListener("blur", onHoverLeave);
        clearTimeout(timeout);
    });
}
