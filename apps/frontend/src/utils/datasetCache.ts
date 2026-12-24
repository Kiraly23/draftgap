import type { Dataset } from "@draftgap/core/src/models/dataset/Dataset";
import { step } from "./timings";

const DB_NAME = "draftgap-datasets";
const STORE_NAME = "datasets";

function openDatabase() {
    return new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, 1);
        request.onupgradeneeded = () => {
            request.result.createObjectStore(STORE_NAME);
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function withStore<T>(
    mode: IDBTransactionMode,
    operation: (store: IDBObjectStore) => IDBRequest<T>,
) {
    const db = await openDatabase();
    try {
        return await new Promise<T>((resolve, reject) => {
            const request = operation(
                db.transaction(STORE_NAME, mode).objectStore(STORE_NAME),
            );
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    } finally {
        db.close();
    }
}

// Cache failures must never break dataset loading (private browsing,
// storage quota, ...), so every helper swallows errors.
//
// The file is kept as it was downloaded. Kept as an object, the 30 days (about
// 50 MB) froze the page for 330 to 450 ms at each start while the browser
// rebuilt it, and 240 ms more to save it: parsing the text takes half as long.
export type CachedDataset = { file: Blob; modified: string | null };

export async function readDataset(file: Blob) {
    const text = await file.text();
    return step("lecture des statistiques", () => JSON.parse(text) as Dataset);
}

export async function getCachedDataset(key: string) {
    try {
        const cached = (await withStore("readonly", (store) =>
            store.get(key),
        )) as CachedDataset | undefined;
        return cached && { ...cached, dataset: await readDataset(cached.file) };
    } catch {
        return undefined;
    }
}

export async function setCachedDataset(key: string, cached: CachedDataset) {
    try {
        await withStore("readwrite", (store) => store.put(cached, key));
    } catch {
        // ignore
    }
}

export async function pruneDatasetCache(currentVersionPrefix: string) {
    try {
        const keys = await withStore("readonly", (store) => store.getAllKeys());
        const staleKeys = keys.filter(
            (key) =>
                typeof key !== "string" ||
                !key.startsWith(currentVersionPrefix),
        );
        await Promise.all(
            staleKeys.map((key) =>
                withStore("readwrite", (store) => store.delete(key)),
            ),
        );
    } catch {
        // ignore
    }
}
