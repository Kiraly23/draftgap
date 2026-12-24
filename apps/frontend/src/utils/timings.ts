/**
 * How long the app takes to answer, measured by itself at each moment that
 * matters and kept between sessions. Durations only: nothing about you.
 */
import { asRecord, readStored, writeStored } from "./storage";

export const MOMENTS = [
    "start",
    "data",
    "enter",
    "pick",
    "ban",
    "role",
    "mode",
    "sync",
    "other",
] as const;
export type Moment = (typeof MOMENTS)[number];
export type Timing = {
    /** From the change to the screen that shows it, in ms. */
    ms: number;
    /** Longest the page could not answer meanwhile; 0 for none. */
    freeze: number;
    /** The computation that took most of that freeze, if one did. */
    cause?: string;
};
export type Timings = Partial<Record<Moment, Timing[]>>;

/** By moment, the latest ones. */
const KEEP = 100;
/** The browser tells of a freeze a little after it. */
const SETTLE_MS = 1000;
/** Past this the window was hidden or the computer asleep. */
const MAX_PAINT_MS = 10_000;
/** Shorter computations are not worth naming. */
const MIN_STEP_MS = 5;

type Period = { start: number; end: number };
const overlap = (a: Period, b: Period) =>
    Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));

export function createTimings(options: {
    load: () => Timings;
    save: (timings: Timings) => void;
    now: () => number;
    later: (run: () => void) => void;
}) {
    const { load, save, now, later } = options;
    let timings: Timings | undefined;
    let freezes: Period[] = [];
    let steps: (Period & { name: string })[] = [];
    let open: { moment: Moment; start: number; end?: number }[] = [];

    function add(moment: Moment, timing: Timing) {
        timings ??= load();
        timings = {
            ...timings,
            [moment]: [...(timings[moment] ?? []), timing].slice(-KEEP),
        };
        save(timings);
    }
    /** What ran during most of a freeze; the browser itself otherwise. */
    function causeOf(freeze: Period) {
        const by = new Map<string, number>();
        for (const s of steps)
            by.set(s.name, (by.get(s.name) ?? 0) + overlap(s, freeze));
        const [name, ms] =
            [...by].sort((a, b) => b[1] - a[1])[0] ?? (["", 0] as const);
        return ms > (freeze.end - freeze.start) / 2 ? name : undefined;
    }
    const asTiming = (ms: number, during: Period[]): Timing => {
        const worst = during.reduce<Period | undefined>(
            (a, b) => (a && a.end - a.start >= b.end - b.start ? a : b),
            undefined,
        );
        return {
            ms: Math.round(ms),
            freeze: worst ? Math.round(worst.end - worst.start) : 0,
            cause: worst && causeOf(worst),
        };
    };

    /** Starts a moment; the answer ends it, `false` when it does not count. */
    function begin(moment: Moment, start = now()) {
        const period: (typeof open)[number] = { moment, start };
        open.push(period);
        return (counts = true) => {
            if (period.end !== undefined) return;
            period.end = now();
            later(() => {
                if (counts)
                    add(
                        moment,
                        asTiming(
                            period.end! - start,
                            freezes.filter(
                                (f) => overlap(f, period as Period) > 0,
                            ),
                        ),
                    );
                // Kept a while, for a freeze told late
                later(() => {
                    open = open.filter((p) => p !== period);
                });
            });
        };
    }

    return {
        begin,
        /** The browser saw the page freeze. */
        freeze(start: number, ms: number) {
            const freeze = { start, end: start + ms };
            freezes = [
                ...freezes.filter((f) => f.end > start - 60_000),
                freeze,
            ];
            later(() => {
                const known = open.some(
                    (p) =>
                        overlap(freeze, {
                            start: p.start,
                            end: p.end ?? Infinity,
                        }) > 0,
                );
                if (!known) add("other", asTiming(ms, [freeze]));
            });
        },
        /** Runs a computation, to name it if the page freezes meanwhile. */
        step<T>(name: string, compute: () => T): T {
            const start = now();
            try {
                return compute();
            } finally {
                const end = now();
                if (end - start >= MIN_STEP_MS)
                    steps = [
                        ...steps.filter((s) => s.end > start - 60_000),
                        { name, start, end },
                    ];
            }
        },
        all: () => (timings ??= load()),
        clear() {
            timings = {};
            save(timings);
        },
    };
}

const isTiming = (value: unknown): value is Timing => {
    const { ms, freeze, cause } = (value ?? {}) as Record<string, unknown>;
    return (
        Number.isFinite(ms) &&
        Number.isFinite(freeze) &&
        (cause === undefined || typeof cause === "string")
    );
};
export const parseTimings = (value: unknown): Timings => {
    const saved = asRecord<unknown>(value);
    return Object.fromEntries(
        MOMENTS.flatMap((moment) => {
            const list = saved[moment];
            return Array.isArray(list) ? [[moment, list.filter(isTiming)]] : [];
        }),
    );
};

const KEY = "draftgap-timings";
const app = createTimings({
    load: () => readStored<Timings>(KEY, parseTimings, () => ({})),
    save: (timings) => writeStored(KEY, timings),
    now: () => performance.now(),
    later: (run) => void setTimeout(run, SETTLE_MS),
});
export const { step, clear: clearTimings, all: timings } = app;
/** A moment that lasts: starting, loading, syncing. */
export const spanOf = app.begin;

/** Runs once what has just changed is on screen, told if one could see it. */
export const afterPaint = (run: (seen: boolean) => void) => {
    if (typeof requestAnimationFrame === "undefined") return;
    const asked = performance.now();
    const hidden = document.hidden;
    requestAnimationFrame(() =>
        setTimeout(() =>
            run(
                !hidden &&
                    !document.hidden &&
                    performance.now() - asked < MAX_PAINT_MS,
            ),
        ),
    );
};
/** Measures from a change, now or at `start`, to the screen that shows it. */
export function measure(moment: Moment, start = performance.now()) {
    if (typeof requestAnimationFrame === "undefined") return;
    afterPaint(app.begin(moment, start));
}

let watching = false;
export const watched = () => watching;
/** Listens to the browser's reports of a page too busy to answer. */
export function watchFreezes() {
    if (watching || typeof PerformanceObserver === "undefined") return;
    if (!PerformanceObserver.supportedEntryTypes?.includes("longtask")) return;
    watching = true;
    new PerformanceObserver((list) => {
        for (const { startTime, duration } of list.getEntries())
            app.freeze(startTime, duration);
    }).observe({ type: "longtask", buffered: true });
}
