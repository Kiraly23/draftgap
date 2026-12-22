/** Whether a key goes to a field being typed in, and not to a shortcut. */
export const isTyping = (e: KeyboardEvent) =>
    !!(e.target as Element | null)?.closest?.(
        "input, textarea, select, [contenteditable=true]",
    );
