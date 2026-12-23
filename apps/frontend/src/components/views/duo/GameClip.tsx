import { Show, createEffect, createResource, createSignal, on } from "solid-js";
import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { DuoGame } from "@draftgap/core/src/duo/duo";
import {
    VideoFile,
    clipStart,
    findRecording,
} from "@draftgap/core/src/duo/recordings";
import { useUser } from "../../../contexts/UserContext";
import { useMedia } from "../../../hooks/useMedia";
import { logError } from "../../../utils/log";
import { recordedGames } from "../../../utils/obs";

/**
 * A folder's videos, read once and kept: the app stays open between games,
 * so a recording missing from it makes the caller read the folder again.
 */
const listings = new Map<string, Promise<VideoFile[]>>();

function listFolder(folder: string, fresh = false) {
    let listing = fresh ? undefined : listings.get(folder);
    if (!listing) {
        listing = invoke<VideoFile[]>("list_videos", {
            folders: [folder],
        }).catch((error) => {
            logError("recordings", error);
            listings.delete(folder);
            return [];
        });
        listings.set(folder, listing);
    }
    return listing;
}

/**
 * The recording of a game in a folder from the settings, if there is one:
 * yours, or your duo's synced folder.
 */
export function useRecording(
    folder: () => string | undefined,
    game: () => Pick<DuoGame, "gameId" | "playedAt" | "duration">,
    /** Your own recordings: the file OBS wrote for this game comes first. */
    own = false,
) {
    const { isDesktop } = useMedia();
    const [recording] = createResource(
        () =>
            isDesktop
                ? {
                      folder: folder(),
                      game: game(),
                      // OBS gives its file a moment after the game
                      recorded: own
                          ? recordedGames()[game().gameId]
                          : undefined,
                  }
                : undefined,
        async ({ folder, game, recorded }) => {
            if (recorded) {
                // Listing its folder also opens it to the player
                const dir = recorded.replace(/[\\/][^\\/]*$/, "");
                const find = (files: VideoFile[]) =>
                    files.find((f) => f.path === recorded);
                const file =
                    find(await listFolder(dir)) ??
                    find(await listFolder(dir, true));
                if (file) return file;
            }
            if (!folder) return undefined;
            return (
                findRecording(await listFolder(folder), game) ??
                findRecording(await listFolder(folder, true), game)
            );
        },
    );
    return recording;
}

/**
 * A moment of the game in its recording, started a few seconds early. The
 * nudge buttons calibrate, once for all games, how much the tool records
 * after the game ends.
 */
export function ClipPlayer(props: {
    recording: VideoFile;
    /** Seconds into the game. */
    at: number;
    gameDuration: number;
    onClose: () => void;
}) {
    const { config, setConfig } = useUser();
    let video: HTMLVideoElement | undefined;
    const [short, setShort] = createSignal(false);

    const tail = () => config.videoTailSeconds ?? 0;
    const seek = () => {
        if (!video || !Number.isFinite(video.duration)) return;
        setShort(video.duration < props.gameDuration);
        const start = clipStart(
            props.at,
            video.duration,
            props.gameDuration,
            tail(),
        );
        if (start === undefined) return;
        video.currentTime = start;
        void video.play().catch(() => undefined);
    };
    // Another moment picked while the player is open
    createEffect(on(() => props.at, seek, { defer: true }));
    const nudge = (seconds: number) => {
        setConfig({ videoTailSeconds: tail() + seconds });
        seek();
    };

    return (
        <div class="flex flex-col gap-2 rounded-lg border border-line bg-black/40 p-2">
            <video
                ref={video}
                class="w-full rounded-md"
                src={convertFileSrc(props.recording.path)}
                controls
                preload="metadata"
                onLoadedMetadata={seek}
                // Moved or deleted since: the folders are read again
                onError={() => listings.clear()}
            />
            <div class="flex flex-wrap items-center gap-2 text-[12px] text-ink-3">
                <span>Le clip tombe trop tôt ou trop tard ?</span>
                <button
                    class="rounded border border-line px-1.5 hover:text-ink"
                    onClick={() => nudge(5)}
                >
                    −5 s
                </button>
                <button
                    class="rounded border border-line px-1.5 hover:text-ink"
                    onClick={() => nudge(-5)}
                >
                    +5 s
                </button>
                <span>réglé pour toutes les parties</span>
                <button
                    class="ml-auto rounded border border-line px-1.5 hover:text-ink"
                    onClick={() => props.onClose()}
                >
                    Fermer
                </button>
            </div>
            <Show when={short()}>
                <span class="text-[12px] text-ink-3">
                    Cette vidéo est plus courte que la partie : sans doute un
                    moment fort, pas la partie entière.
                </span>
            </Show>
        </div>
    );
}
