import { createSignal } from "solid-js";
import { logError } from "./log";

const [storageFailed, setStorageFailed] = createSignal(false);
/** Whether something could not be saved: it is lost when the app closes. */
export { storageFailed };

/** Keys whose content could be neither read nor set aside: never written. */
const locked = new Set<string>();

/**
 * Reads a saved value. One that cannot be read is copied to
 * `<key>-unreadable` before the fallback is used, since the next save would
 * otherwise erase it for good.
 */
export function readStored<T>(
    key: string,
    parse: (value: unknown) => T,
    fallback: () => T,
): T {
    let raw: string | null = null;
    try {
        raw = localStorage.getItem(key);
        return raw === null ? fallback() : parse(JSON.parse(raw));
    } catch (e) {
        logError("storage", `${key} could not be read: ${e}`);
        try {
            if (raw === null) throw e;
            const copy = `${key}-unreadable`;
            // The first copy is the one with the most in it
            if (localStorage.getItem(copy) === null) {
                localStorage.setItem(copy, raw);
            }
        } catch {
            locked.add(key);
        }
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
        setStorageFailed(false);
        return true;
    } catch (e) {
        logError("storage", `${key} could not be saved: ${e}`);
        setStorageFailed(true);
        return false;
    }
}
