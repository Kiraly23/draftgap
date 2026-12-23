/**
 * Waits for a video to get somewhere ("loadedmetadata", "seeked"). Fails when
 * the video does, or when nothing comes in time.
 */
export function mediaEvent(target: EventTarget, name: string, ms = 15_000) {
    return new Promise<void>((resolve, reject) => {
        const settle = (error?: Error) => {
            clearTimeout(timer);
            target.removeEventListener(name, done);
            target.removeEventListener("error", failed);
            if (error) reject(error);
            else resolve();
        };
        const done = () => settle();
        const failed = () => settle(new Error("The video could not be read"));
        const timer = setTimeout(
            () => settle(new Error(`No "${name}" from the video`)),
            ms,
        );
        target.addEventListener(name, done);
        target.addEventListener("error", failed);
    });
}
