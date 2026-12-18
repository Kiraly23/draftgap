import { Placement } from "@popperjs/core";
import { Accessor, JSX, createRoot, onCleanup, onMount } from "solid-js";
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
        popoverTarget,
        setPopoverTarget,
        setPopoverVisible,
    } = useTooltip();

    let timeout: NodeJS.Timeout | undefined;
    // The content is built on hover, outside the component: give it a root
    // so its computations stop once hidden instead of running on stale data
    let disposeContent: (() => void) | undefined;

    // Hover, or keyboard focus for what can take it
    const onHover = () => {
        disposeContent?.();
        const { content, placement, delay } = createRoot((dispose) => {
            disposeContent = dispose;
            return accessor();
        });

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
        disposeContent?.();
        disposeContent = undefined;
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
        disposeContent?.();
        // Removed while hovered (a tab switched away): no mouseleave comes
        if (popoverTarget() === el) setPopoverVisible(false);
    });
}
