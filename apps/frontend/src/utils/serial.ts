/** Runs tasks one after the other: each waits for the end of the last. */
export function createSerialQueue() {
    let last: Promise<unknown> = Promise.resolve();
    return (task: () => Promise<void>) => {
        const next = last.then(task, task);
        // A failed task must not stop those that follow
        last = next.catch(() => undefined);
        return next;
    };
}
