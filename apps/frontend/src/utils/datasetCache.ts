import { Dataset } from "@draftgap/core/src/models/dataset/Dataset";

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
export async function getCachedDataset(key: string) {
    try {
        return (await withStore("readonly", (store) => store.get(key))) as
            Dataset | undefined;
    } catch {
        return undefined;
    }
}

export async function setCachedDataset(key: string, dataset: Dataset) {
    try {
        await withStore("readwrite", (store) => store.put(dataset, key));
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
