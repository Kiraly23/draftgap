import { For, createEffect, createResource, onCleanup } from "solid-js";
import { invoke } from "@tauri-apps/api/core";
import { logError } from "../../../utils/log";
import { DeathRead } from "@draftgap/core/src/review/game-review";
import {
    MINIMAP_PIXELS,
    enemiesNear,
    readMinimap,
    sightBefore,
} from "@draftgap/core/src/review/minimap-read";
import { cn } from "../../../utils/style";
import { mediaEvent } from "../../../utils/media";
import { clock, minimapSize } from "./reviewState";

/** The minimap's margin from the corner, a share of the video's height. */
const MARGIN = 0.007;

/** Where the minimap is in a frame of the recording, in its pixels. */
export function minimapBox(video: HTMLVideoElement) {
    const h = video.videoHeight;
    const w = video.videoWidth;
    const side = minimapSize() * h;
    const margin = MARGIN * h;
    return { x: w - margin - side, y: h - margin - side, side };
}

function draw(canvas: HTMLCanvasElement, video: HTMLVideoElement) {
    if (!video.videoWidth) return;
    const box = minimapBox(video);
    const context = canvas.getContext("2d");
    context?.drawImage(
        video,
        box.x,
        box.y,
        box.side,
        box.side,
        0,
        0,
        canvas.width,
        canvas.height,
    );
}

/**
 * The game's own minimap, cut out of the video as it plays and shown big:
 * the real positions, and the fog of war, not an estimate.
 */
export function MinimapLoupe(props: {
    video: HTMLVideoElement | undefined;
    class?: string;
}) {
    let canvas: HTMLCanvasElement | undefined;
    createEffect(() => {
        const video = props.video;
        // Read so a new size redraws at once
        minimapSize();
        if (!video || !canvas) return;
        let stopped = false;
        const paint = () => canvas && draw(canvas, video);
        // Every frame while it plays, once after each jump
        const loop = () => {
            if (stopped) return;
            paint();
            if ("requestVideoFrameCallback" in video) {
                video.requestVideoFrameCallback(loop);
            }
        };
        loop();
        video.addEventListener("seeked", paint);
        video.addEventListener("loadeddata", paint);
        onCleanup(() => {
            stopped = true;
            video.removeEventListener("seeked", paint);
            video.removeEventListener("loadeddata", paint);
        });
    });
    return (
        <canvas
            ref={canvas}
            width={400}
            height={400}
            class={cn("block aspect-square rounded-md bg-black", props.class)}
        />
    );
}

/**
 * Takes pictures of the minimap at given times of the recording, one after
 * the other, with a video of its own so the one you watch does not move.
 */
export function createSnapshotter(src: () => string | undefined) {
    const video = document.createElement("video");
    video.muted = true;
    video.preload = "auto";
    type Job = { time: number; canvas: HTMLCanvasElement };
    let queue: Job[] = [];
    let busy = false;

    let current: string | undefined;
    createEffect(() => {
        const s = src();
        if (s === current) return;
        // Pictures asked of another game's video are dropped; those asked
        // before the first video is known wait for it
        if (current !== undefined) queue = [];
        current = s;
        if (s) video.src = s;
        else video.removeAttribute("src");
        void next();
    });
    onCleanup(() => {
        queue = [];
        video.removeAttribute("src");
        video.load();
    });

    async function next() {
        // Without a video yet, the pictures asked for wait for it
        if (busy || !current) return;
        const job = queue.shift();
        if (!job) return;
        busy = true;
        const from = current;
        try {
            if (video.readyState < 1) {
                if (video.error) throw new Error(video.error.message);
                await mediaEvent(video, "loadedmetadata");
            }
            // The video changed meanwhile: this picture is another game's
            if (from !== current) return;
            const seeked = mediaEvent(video, "seeked");
            video.currentTime = Math.max(0, job.time);
            await seeked;
            // "seeked" comes before the frame is decoded: drawn then, it
            // would be black
            await Promise.race([
                new Promise((resolve) =>
                    video.requestVideoFrameCallback(resolve),
                ),
                new Promise((resolve) => setTimeout(resolve, 1500)),
            ]);
            if (from === current) draw(job.canvas, video);
        } catch (e) {
            // This picture is missing; the others are still tried
            logError("review-snapshot", e);
        } finally {
            busy = false;
            void next();
        }
    }

    return (time: number, canvas: HTMLCanvasElement) => {
        queue.push({ time, canvas });
        void next();
    };
}

/** Seconds before a death the strip shows the map at. */
const BEFORE = [15, 5, 0];

/**
 * The real minimap just before a death: where their jungler was, and
 * whether you could see them. A click plays the video from there.
 */
export function DeathStrip(props: {
    /** Seconds into the game. */
    at: number;
    /** Video time of the game's start. */
    offset: number;
    snap: (time: number, canvas: HTMLCanvasElement) => void;
    onSeek: (at: number) => void;
}) {
    return (
        <span class="mt-1 flex gap-1.5">
            <For each={BEFORE}>
                {(before) => {
                    const at = () => props.at - before;
                    let canvas: HTMLCanvasElement | undefined;
                    // Again when the video's calibration moves
                    createEffect(() => {
                        if (canvas) props.snap(at() + props.offset, canvas);
                    });
                    return (
                        <span
                            role="button"
                            tabIndex={0}
                            title={`La mini-carte à ${clock(at())}`}
                            class="flex cursor-pointer flex-col items-center gap-0.5 rounded-md hover:ring-1 hover:ring-ink-3"
                            onClick={(e) => {
                                e.stopPropagation();
                                props.onSeek(at());
                            }}
                            onKeyDown={(e) => {
                                if (e.key !== "Enter") return;
                                e.stopPropagation();
                                props.onSeek(at());
                            }}
                        >
                            <canvas
                                width={180}
                                height={180}
                                class="block h-[84px] w-[84px] rounded bg-black"
                                ref={canvas}
                            />
                            <span class="text-[10px] tabular-nums text-ink-3">
                                {before ? `−${before} s` : "mort"}
                            </span>
                        </span>
                    );
                }}
            </For>
        </span>
    );
}

/** Seconds before a death the minimap is read at, oldest first. */
const SIGHT_BEFORE = [15, 10, 5];
/** Pictures asked of the app at once. */
const FRAMES_A_CALL = 60;

export type Sight = ReturnType<typeof sightBefore>;

/**
 * For each death, what the recording's minimap showed around it just
 * before: enemies there to be seen, gone into the fog, or none at all.
 * Read in the background; a death missing from the map is still being read
 * or could not be.
 */
export function createSight(
    deaths: () => DeathRead[],
    path: () => string | undefined,
    offset: () => number | undefined,
) {
    const [sight] = createResource(
        () => {
            const p = path();
            const o = offset();
            return p && o !== undefined
                ? { path: p, offset: o, size: minimapSize(), deaths: deaths() }
                : undefined;
        },
        ({ path, offset, size, deaths }) =>
            readSight(path, offset, size, deaths).catch((error) => {
                // A recording that cannot be read leaves the deaths as they are
                logError("minimap", error);
                return new Map<DeathRead, Sight>();
            }),
    );
    return sight;
}

async function readSight(
    path: string,
    offset: number,
    size: number,
    deaths: DeathRead[],
) {
    const read = deaths.filter((d) => d.spot);
    const times = read.flatMap((d) =>
        SIGHT_BEFORE.map((before) => d.at - before + offset),
    );
    const counts: (number | undefined)[] = [];
    for (let i = 0; i < times.length; i += FRAMES_A_CALL) {
        const chunk = times.slice(i, i + FRAMES_A_CALL);
        const bytes = new Uint8Array(
            await invoke<ArrayBuffer>("minimap_frames", {
                path,
                times: chunk,
                size,
            }),
        );
        const frame = MINIMAP_PIXELS * MINIMAP_PIXELS * 3;
        for (let k = 0; k < chunk.length; k++) {
            const rgb = bytes.subarray(k * frame, (k + 1) * frame);
            const d = read[Math.floor((i + k) / SIGHT_BEFORE.length)];
            // A black picture is a time the video does not have
            const blank = rgb.every((v) => v === 0);
            counts.push(
                blank
                    ? undefined
                    : enemiesNear(readMinimap(rgb), d.spot!.x, d.spot!.y),
            );
            // Let the page breathe between two pictures
            await new Promise((resolve) => setTimeout(resolve, 0));
        }
    }
    const out = new Map<DeathRead, Sight>();
    read.forEach((d, n) => {
        out.set(
            d,
            sightBefore(
                counts.slice(
                    n * SIGHT_BEFORE.length,
                    (n + 1) * SIGHT_BEFORE.length,
                ),
            ),
        );
    });
    return out;
}

/** What the minimap showed before a death, said plainly. */
export function sightText(sight: Sight, who: "me" | "partner") {
    const near = who === "me" ? "près de toi" : "près de ton duo";
    switch (sight) {
        case "seen":
            return `Ennemis visibles ${near} 5 s avant : le danger se voyait.`;
        case "lost":
            return `Ennemis vus ${near} plus tôt, puis passés dans le brouillard.`;
        case "fog":
            return `Aucun ennemi visible ${near} dans les 15 s avant : ils sont sortis du brouillard.`;
        default:
            return undefined;
    }
}
