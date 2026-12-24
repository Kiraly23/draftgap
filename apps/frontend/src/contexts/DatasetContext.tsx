import {
    JSXElement,
    createContext,
    createEffect,
    createMemo,
    createResource,
    useContext,
} from "solid-js";
import {
    DATASET_VERSION,
    Dataset,
} from "@draftgap/core/src/models/dataset/Dataset";
import { completeDataset } from "@draftgap/core/src/models/dataset/complete-dataset";
import { EloBracket } from "@draftgap/core/src/models/rank/elo-bracket";
import { afterPaint, spanOf, step } from "../utils/timings";
import { useUser } from "./UserContext";
import {
    getCachedDataset,
    setCachedDataset,
    pruneDatasetCache,
    readDataset,
} from "../utils/datasetCache";

type DatasetKey = { tier: EloBracket; name: "30-days" | "current-patch" };

const DATASET_BASE_URL =
    import.meta.env.VITE_DATASET_BASE_URL || "https://bucket.draftgap.com";

const CACHE_PREFIX = `file-v${DATASET_VERSION}/`;
const datasetCacheKey = ({ tier, name }: DatasetKey) =>
    `${CACHE_PREFIX}${tier}/${name}`;

/** Undefined when it fails, or when it is still the one `known` names. */
const fetchDataset = async (
    { tier, name }: DatasetKey,
    known?: string | null,
) => {
    try {
        const response = await fetch(
            `${DATASET_BASE_URL}/datasets/v${DATASET_VERSION}/${tier}/${name}.json`,
            { cache: "no-store" },
        );
        const modified = response.headers.get("last-modified");
        if (known && modified === known) {
            // About 50 MB that would change nothing
            void response.body?.cancel();
            return undefined;
        }
        if (!response.ok) throw new Error(`dataset: ${response.status}`);
        const file = await response.blob();
        return { file, modified, dataset: await readDataset(file) };
    } catch (err) {
        console.error(err);
        return undefined;
    }
};

function createDatasetContext() {
    const { config } = useUser();

    pruneDatasetCache(CACHE_PREFIX);

    // Serve the cached copy instantly (if any) and refresh it from the
    // network in the background, so startup never waits on the download.
    function createCachedDatasetResource(name: DatasetKey["name"]) {
        let requestId = 0;
        const save = (
            key: DatasetKey,
            { file, modified }: { file: Blob; modified: string | null },
        ) => setCachedDataset(datasetCacheKey(key), { file, modified });
        const [resource, { mutate }] = createResource(
            () => ({ tier: config.eloBracket, name }),
            async (key: DatasetKey) => {
                const id = ++requestId;
                const cached = await getCachedDataset(datasetCacheKey(key));

                const refresh = fetchDataset(key, cached?.modified).then(
                    async (fresh) => {
                        if (fresh) await save(key, fresh);
                        return fresh?.dataset;
                    },
                );

                if (!cached) return refresh;

                refresh.then((fresh) => {
                    // Drop the response if the elo bracket changed meanwhile
                    if (fresh && id === requestId) mutate(() => fresh);
                });
                return cached.dataset;
            },
        );

        /** Downloads the published dataset now, for after a sync. */
        async function reload() {
            const key = { tier: config.eloBracket, name };
            const id = ++requestId;
            const fresh = await fetchDataset(key);
            if (!fresh)
                throw new Error("Téléchargement du dataset impossible.");
            await save(key, fresh);
            if (id === requestId) mutate(() => fresh.dataset);
        }

        return [resource, reload] as const;
    }

    const [currentPatch, reloadCurrentPatch] =
        createCachedDatasetResource("current-patch");
    const [dataset30Days, reload30Days] =
        createCachedDatasetResource("30-days");

    const completed = createMemo(() => {
        const patch = currentPatch();
        const month = dataset30Days();
        return patch && month
            ? step("préparation des statistiques", () =>
                  completeDataset(patch, month),
              )
            : patch;
    });
    // eslint-disable-next-line solid/reactivity -- an accessor, read by its callers
    const dataset = Object.defineProperty(() => completed(), "state", {
        get: () => currentPatch.state,
    }) as (() => Dataset | undefined) & Pick<typeof currentPatch, "state">;

    async function reloadDataset() {
        await Promise.all([reloadCurrentPatch(), reload30Days()]);
    }

    const isLoaded = () =>
        dataset() !== undefined && dataset30Days() !== undefined;
    const shown = [spanOf("data"), spanOf("start", 0)];
    createEffect(() => {
        if (isLoaded()) afterPaint((seen) => shown.splice(0).map((end) => end(seen)));
    });

    createEffect(() => {
        (window as any).DRAFTGAP_DEBUG = (window as any).DRAFTGAP_DEBUG || {};
        (window as any).DRAFTGAP_DEBUG.dataset = dataset;
        (window as any).DRAFTGAP_DEBUG.dataset30Days = dataset30Days;
    });

    return {
        dataset,
        dataset30Days,
        isLoaded,
        reloadDataset,
    };
}

const DatasetContext = createContext<ReturnType<typeof createDatasetContext>>();

export function DatasetProvider(props: { children: JSXElement }) {
    return (
        <DatasetContext.Provider value={createDatasetContext()}>
            {props.children}
        </DatasetContext.Provider>
    );
}

export function useDataset() {
    const useCtx = useContext(DatasetContext);
    if (!useCtx) throw new Error("No DatasetContext found");

    return useCtx;
}
