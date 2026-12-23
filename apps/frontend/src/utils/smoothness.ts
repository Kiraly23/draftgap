/** Longest the page may stay busy before a click feels late. */
const NOTICED_MS = 50;

let freezes: number[] = [];
let watching = false;
/** Counts the moments the page was too busy to answer, from now on. */
export function watchSmoothness() {
    if (watching || typeof PerformanceObserver === "undefined") return;
    if (!PerformanceObserver.supportedEntryTypes?.includes("longtask")) return;
    watching = true;
    new PerformanceObserver((list) => {
        for (const { duration } of list.getEntries())
            if (duration > NOTICED_MS) freezes.push(duration);
    }).observe({ type: "longtask" });
}
export const resetSmoothness = () => void (freezes = []);
/** Undefined where the browser does not tell. */
export const smoothness = () =>
    watching
        ? { freezes: freezes.length, longest: Math.max(0, ...freezes) }
        : undefined;
