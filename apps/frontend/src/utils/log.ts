import { invoke, isTauri } from "@tauri-apps/api/core";

/**
 * The same message is not written again within this window. The client
 * integration retries every couple of seconds while the client is closed, and
 * a log that repeats one line a thousand times hides the line that matters.
 */
const REPEAT_WINDOW_MS = 60_000;

let lastMessage: string | undefined;
let lastLoggedAt = 0;

function describe(error: unknown) {
    if (error instanceof Error) {
        return error.stack ? `${error.message}\n${error.stack}` : error.message;
    }
    return typeof error === "string" ? error : JSON.stringify(error);
}

/**
 * Report a failure to the console and, in the desktop app, to a log file that
 * outlives the window — so a freeze can be diagnosed after the fact.
 * Never throws: logging must not become the next failure.
 */
export function logError(context: string, error: unknown) {
    const message = `[${context}] ${describe(error)}`;
    console.error(message);

    const now = Date.now();
    if (message === lastMessage && now - lastLoggedAt < REPEAT_WINDOW_MS) {
        return;
    }
    lastMessage = message;
    lastLoggedAt = now;

    if (!isTauri()) return;
    invoke("append_log", {
        line: `${new Date(now).toISOString()} ${message}`,
    }).catch(() => {
        // Nowhere left to report it
    });
}
