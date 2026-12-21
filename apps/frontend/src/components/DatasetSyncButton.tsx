import { createSignal } from "solid-js";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Icon } from "solid-heroicons";
import { arrowPath } from "solid-heroicons/solid-mini";
import { displayNameByEloBracket } from "@draftgap/core/src/models/rank/elo-bracket";
import { useDataset } from "../contexts/DatasetContext";
import { useUser } from "../contexts/UserContext";
import { logError } from "../utils/log";
import { cn } from "../utils/style";
import { buttonVariants } from "./common/Button";

/**
 * Rebuilds the data of the elo bracket in use from lolalytics, publishes it,
 * then loads it, instead of waiting for the next scheduled run. Desktop only:
 * the pipeline runs from the source checkout on this machine.
 */
export function DatasetSyncButton() {
    const { reloadDataset } = useDataset();
    const { config } = useUser();

    const [syncing, setSyncing] = createSignal(false);
    const [progress, setProgress] = createSignal("");
    const [error, setError] = createSignal<string>();

    async function sync() {
        if (syncing()) return;
        setSyncing(true);
        setError(undefined);
        setProgress("Démarrage…");

        // The pipeline builds the current patch, then the last 30 days, in
        // batches of champions
        let phase = "patch";
        const unlisten = await listen<string>("dataset-sync", ({ payload }) => {
            const version = payload.match(/^Getting dataset for version (\S+)/);
            if (version) phase = version[1] === "30" ? "30 jours" : "patch";

            const batch = payload.match(/^Processing batch (\d+) of (\d+)/);
            if (batch) {
                setProgress(`${phase} ${Number(batch[1]) + 1}/${batch[2]}`);
            }
            if (payload.startsWith("Prior games")) setProgress("Publication…");
        });

        try {
            await invoke("sync_dataset", { elo: config.eloBracket });
            setProgress("Chargement…");
            await reloadDataset();
        } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
            logError("dataset-sync", e);
        } finally {
            unlisten();
            setSyncing(false);
        }
    }

    return (
        <button
            type="button"
            onClick={() => void sync()}
            disabled={syncing()}
            title={
                error() ??
                `Récupérer les données ${displayNameByEloBracket[config.eloBracket]} maintenant`
            }
            class={cn(
                buttonVariants({ variant: "transparent" }),
                "px-1 flex items-center gap-1 text-xs uppercase text-neutral-300",
                error() && "text-red-400",
            )}
        >
            <Icon
                path={arrowPath}
                class={cn("w-5", syncing() && "animate-spin")}
            />
            <span>
                {syncing() ? progress() : error() ? "Échec" : "Sync data"}
            </span>
        </button>
    );
}
