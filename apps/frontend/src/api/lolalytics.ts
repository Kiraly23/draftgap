import { invoke, isTauri } from "@tauri-apps/api/core";
import {
    LolalyticsBuildFetcher,
    lolalyticsBuildPath,
    parseLolalyticsBuildPage,
} from "@draftgap/core/src/builds/data";

/**
 * One lolalytics build page. lolalytics does not answer other origins, so the
 * desktop app fetches it; in development the Vite server relays it instead
 * (see `/lolalytics` in vite.config.ts). The web build has no way to reach it.
 */
export const fetchLolalyticsBuild: LolalyticsBuildFetcher = async (request) => {
    let html: string | null;
    if (isTauri()) {
        html = await invoke<string | null>("get_lolalytics_build", {
            champion: request.champion,
            lane: request.lane,
            tier: request.tier,
            patch: request.patch,
            vs: request.vs ?? null,
            vsLane: request.vsLane ?? null,
        });
    } else if (import.meta.env.DEV) {
        const res = await fetch(`/lolalytics${lolalyticsBuildPath(request)}`);
        if (res.status === 404) return undefined;
        if (!res.ok) throw new Error(`lolalytics returned ${res.status}`);
        html = await res.text();
    } else {
        throw new Error("Builds are only available in the desktop app");
    }

    return html ? parseLolalyticsBuildPage(html) : undefined;
};
