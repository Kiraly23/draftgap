/**
 * Videos of your games recorded by a tool such as Outplayed, read from a
 * folder on disk to show a death or an objective in the game's analysis.
 *
 * A recording is matched to a game by when its file was last written, which
 * is when the recording stopped: just after the game ended. Synced copies
 * (Google Drive, OneDrive) keep that time, so a duo partner's shared folder
 * works the same way.
 */

export type VideoFile = {
    path: string;
    /** When the file was last written, in ms since the epoch. */
    modifiedMs: number;
    sizeBytes: number;
};

/** A recording stops at most this long before the game's recorded end... */
const BEFORE_END_MS = 2 * 60_000;
/** ...and at most this long after it: the end screen, the save. */
const AFTER_END_MS = 15 * 60_000;
/** A clip starts this long before the moment, to see it coming. */
export const CLIP_LEAD_SECONDS = 10;

/**
 * The recording of a game: written around the time it ended. When several
 * are, the largest is taken, since a whole game outweighs a highlight.
 */
export function findRecording(
    files: VideoFile[],
    game: { playedAt: number; duration: number },
) {
    const end = game.playedAt + game.duration * 1000;
    return files
        .filter(
            (f) =>
                f.modifiedMs >= end - BEFORE_END_MS &&
                f.modifiedMs <= end + AFTER_END_MS,
        )
        .reduce<
            VideoFile | undefined
        >((best, f) => (!best || f.sizeBytes > best.sizeBytes ? f : best), undefined);
}

/**
 * Where in the video a moment of the game starts, in seconds. The video
 * holds the loading screen before the game, so the moment is counted back
 * from its end, which is the game's end; `tailSeconds` is the calibration
 * for what the tool records after it. Nothing for a video shorter than the
 * game: a highlight, not the whole game.
 */
export function clipStart(
    gameSeconds: number,
    videoSeconds: number,
    gameDuration: number,
    tailSeconds: number,
) {
    if (videoSeconds < gameDuration) return undefined;
    const offset = videoSeconds - gameDuration - tailSeconds;
    return Math.max(0, gameSeconds + offset - CLIP_LEAD_SECONDS);
}
