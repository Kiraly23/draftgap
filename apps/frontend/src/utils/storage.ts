import { createSignal } from "solid-js";
import { logError } from "./log";

const [failedKeys, setFailedKeys] = createSignal<ReadonlySet<string>>(
    new Set(),
);
/** Whether something is not saved: it is lost when the app closes. */
export const storageFailed = () => failedKeys().size > 0;

function markSaved(key: string, saved: boolean) {
    if (failedKeys().has(key) !== saved) return;
    const next = new Set(failedKeys());
    if (saved) next.delete(key);
    else next.add(key);
    setFailedKeys(next);
}

/** Keys whose content could be neither read nor set aside: never written. */
const locked = new Set<string>();

/** Copies content aside, next to earlier copies that differ from it. */
function setAside(key: string, raw: string) {
    for (let i = 1; ; i++) {
        const copy = `${key}-unreadable${i === 1 ? "" : `-${i}`}`;
        const existing = localStorage.getItem(copy);
        if (existing === raw) return;
        if (existing === null) {
            localStorage.setItem(copy, raw);
            return;
        }
    }
}

/**
 * Reads a saved value. One that cannot be read is copied to
 * `<key>-unreadable` before the fallback is used, since the next save would
 * otherwise erase it for good. `parse` calls `keepCopy` when it only takes
 * part of the value.
 */
export function readStored<T>(
    key: string,
    parse: (value: unknown, keepCopy: () => void) => T,
    fallback: () => T,
): T {
    let raw: string | null = null;
    const keepCopy = () => {
        try {
            if (raw === null) throw new Error("nothing to copy");
            setAside(key, raw);
        } catch {
            locked.add(key);
        }
    };
    try {
        raw = localStorage.getItem(key);
        return raw === null ? fallback() : parse(JSON.parse(raw), keepCopy);
    } catch (e) {
        logError("storage", `${key} could not be read: ${e}`);
        keepCopy();
        return fallback();
    }
}

/** For values saved as an object by key. */
export function asRecord<T>(value: unknown) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new Error("not a record");
    }
    return value as Record<string, T>;
}

/** Saves a value; says so through `storageFailed` when it cannot. */
export function writeStored(key: string, value: unknown) {
    try {
        if (locked.has(key)) throw new Error("content could not be set aside");
        localStorage.setItem(key, JSON.stringify(value));
        markSaved(key, true);
        return true;
    } catch (e) {
        logError("storage", `${key} could not be saved: ${e}`);
        markSaved(key, false);
        return false;
    }
}
