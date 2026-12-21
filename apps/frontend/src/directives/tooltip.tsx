import { Placement } from "@popperjs/core";
import {
    Accessor,
    JSX,
    catchError,
    createRoot,
    getOwner,
    onCleanup,
    onMount,
} from "solid-js";
import { logError } from "../utils/log";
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

    const owner = getOwner();
    let timeout: NodeJS.Timeout | undefined;
    // The content is built on hover, outside the component: give it a root
    // so its computations stop once hidden instead of running on stale data
    let disposeContent: (() => void) | undefined;

    // Hover, or keyboard focus for what can take it
    const onHover = () => {
        disposeContent?.();
        // Under the element's owner, so its context reaches the content; an
        // error in it closes the tooltip instead of escaping every boundary
        // (built from an event, it has none) and freezing the app
        const params = createRoot((dispose) => {
            disposeContent = dispose;
            return catchError(accessor, (error) => {
                logError("tooltip", error);
                setPopoverVisible(false);
            });
        }, owner);
        if (!params) return;
        const { content, placement, delay } = params;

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
