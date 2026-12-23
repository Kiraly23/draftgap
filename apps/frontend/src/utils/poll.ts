/**
 * Runs `step` again and again, each time after the delay it returns, until
 * stopped. A step still waiting for an answer when it is stopped cannot be
 * interrupted: it asks `active()` after each wait and drops what it got.
 */
export function startPolling(
    step: (active: () => boolean) => Promise<number>,
) {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const active = () => !stopped;

    const run = async () => {
        const delay = await step(active);
        if (!stopped) timer = setTimeout(run, delay);
    };
    void run();

    return () => {
        stopped = true;
        clearTimeout(timer);
    };
}
