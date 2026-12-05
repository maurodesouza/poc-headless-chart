// Reads a Chromium trace (CDP `Tracing`, JSON events) into what a person sees during an
// interaction: the frames the browser presented (`DrawFrame` on the page's compositor), the
// frames it dropped (`PipelineReporter` in `STATE_DROPPED`), and where the time between two
// presented frames went: the main thread's script, garbage collection, style and layout, Blink's
// paint and commit, the raster workers and the display compositor (the "GPU" side, software in
// headless Chromium). Pure: no browser, so it is unit-tested on a recorded trace
// (tests/perf-trace-reader.test.ts). The event names are those of the pinned Playwright's
// Chromium (159); a later Chromium may rename them, and the fixture test says so.

/** One trace event, as `Tracing.dataCollected` hands it. */
export interface TraceEvent {
    readonly name: string;
    readonly cat?: string;
    readonly ph: string;
    /** microseconds */
    readonly ts: number;
    /** microseconds (complete events, `ph: "X"`) */
    readonly dur?: number;
    readonly pid: number;
    readonly tid: number;
    readonly args?: Record<string, unknown>;
}

export interface Distribution {
    readonly p50: number;
    readonly p95: number;
    readonly p99: number;
    readonly max: number;
}

/** Where a frame's time goes. */
export const SPLIT_KEYS = [
    "script",
    "gc",
    "styleLayout",
    "paint",
    "otherMain",
    "raster",
    "gpu",
] as const;

export type SplitKey = (typeof SPLIT_KEYS)[number];

export type FrameSplit = Readonly<Record<SplitKey, number>>;

export interface TraceFrames {
    /** the window read, ms */
    readonly windowMs: number;
    /** frames the page presented in the window */
    readonly presented: number;
    /** presented frames per second */
    readonly fps: number;
    /** time between two presented frames, ms */
    readonly frameMs: Distribution;
    /** frames Chromium's frame reporter counted as dropped (an update not presented in time) */
    readonly droppedFrames: number;
    /** vsyncs (60 Hz) with no new frame between two presented frames */
    readonly missedVsyncs: number;
    /** main-thread tasks of 50 ms or more */
    readonly longTasks: { readonly count: number; readonly totalMs: number };
    /** per presented frame, each kind of work (ms), as distributions over the frames */
    readonly split: Readonly<Record<SplitKey, Distribution>>;
    /** each kind of work over the whole window, ms */
    readonly splitTotalMs: FrameSplit;
    /** the slowest presented frames, with their split (the trace evidence of a spike) */
    readonly worstFrames: readonly ({ readonly ms: number } & FrameSplit)[];
}

const VSYNC_MS = 1000 / 60;
const LONG_TASK_MS = 50;

const SCRIPT = new Set([
    "FunctionCall",
    "EventDispatch",
    "FireAnimationFrame",
    "TimerFire",
    "EvaluateScript",
    "v8.callFunction",
    "v8.run",
    "v8.evaluateModule",
    "RunMicrotasks",
    "FireIdleCallback",
    "V8.Execute",
]);
const STYLE_LAYOUT = new Set([
    "UpdateLayoutTree",
    "Layout",
    "RecalculateStyles",
    "HitTest",
]);
const PAINT = new Set([
    "Paint",
    "PrePaint",
    "Layerize",
    "Commit",
    "PaintImage",
    "UpdateLayer",
    "CompositeLayers",
    "Decode Image",
]);

/** The main-thread kind of an event, by name; undefined: not a kind of its own (counted as its parent's). */
function mainKind(name: string): SplitKey | undefined {
    if (SCRIPT.has(name)) return "script";
    if (
        name === "MinorGC" ||
        name === "MajorGC" ||
        name.startsWith("V8.GC") ||
        name.startsWith("BlinkGC")
    )
        return "gc";
    if (STYLE_LAYOUT.has(name)) return "styleLayout";
    if (PAINT.has(name)) return "paint";
    if (name === "RunTask") return "otherMain";
    return undefined;
}

function quantile(sorted: readonly number[], q: number): number {
    if (sorted.length === 0) return 0;
    const index = Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1);
    return sorted[Math.max(0, index)] ?? 0;
}

const round = (value: number) => Math.round(value * 100) / 100;

export function distribution(values: readonly number[]): Distribution {
    const sorted = [...values].sort((a, b) => a - b);
    return {
        p50: round(quantile(sorted, 0.5)),
        p95: round(quantile(sorted, 0.95)),
        p99: round(quantile(sorted, 0.99)),
        max: round(sorted.at(-1) ?? 0),
    };
}

const emptySplit = (): Record<SplitKey, number> => ({
    script: 0,
    gc: 0,
    styleLayout: 0,
    paint: 0,
    otherMain: 0,
    raster: 0,
    gpu: 0,
});

/** The marks of the window: `performance.mark(start)` and `performance.mark(end)` in the page. */
export interface TraceWindow {
    readonly startMark: string;
    readonly endMark: string;
}

function markTime(
    events: readonly TraceEvent[],
    name: string,
): TraceEvent | undefined {
    return events.find(
        (event) =>
            event.name === name && event.cat?.includes("blink.user_timing"),
    );
}

/** Self time of each complete event of one thread (its duration minus its children's). */
function selfTimes(
    events: readonly TraceEvent[],
): { event: TraceEvent; self: number; kind: SplitKey }[] {
    const sorted = [...events].sort(
        (a, b) => a.ts - b.ts || (b.dur ?? 0) - (a.dur ?? 0),
    );
    const result: { event: TraceEvent; self: number; kind: SplitKey }[] = [];
    const stack: { end: number; entry: (typeof result)[number] }[] = [];
    for (const event of sorted) {
        const dur = event.dur ?? 0;
        while (stack.length > 0 && (stack.at(-1)?.end ?? 0) <= event.ts) {
            stack.pop();
        }
        const parent = stack.at(-1);
        // a child of no kind of its own adds to its parent's kind: its time stays the parent's
        const kind = mainKind(event.name) ?? parent?.entry.kind;
        if (!kind) continue;
        const entry = { event, self: dur, kind };
        if (parent && mainKind(event.name) !== undefined) {
            parent.entry.self -= dur;
        }
        if (mainKind(event.name) !== undefined) {
            result.push(entry);
            stack.push({ end: event.ts + dur, entry });
        }
    }
    return result;
}

/**
 * Reads the frames presented between two marks. The page is the renderer that recorded the
 * start mark; its main thread is the mark's thread.
 */
export function readTrace(
    events: readonly TraceEvent[],
    window: TraceWindow,
): TraceFrames {
    const start = markTime(events, window.startMark);
    const end = markTime(events, window.endMark);
    if (!start || !end) {
        throw new Error(
            `The trace has no "${window.startMark}" / "${window.endMark}" marks`,
        );
    }
    const pid = start.pid;
    const mainTid = start.tid;
    const from = start.ts;
    const to = end.ts;
    const inWindow = (event: TraceEvent) => event.ts >= from && event.ts <= to;

    const draws = events
        .filter(
            (event) =>
                event.name === "DrawFrame" &&
                event.pid === pid &&
                inWindow(event),
        )
        .map((event) => event.ts)
        .sort((a, b) => a - b);
    const intervals = draws
        .slice(1)
        .map((ts, i) => (ts - (draws[i] ?? ts)) / 1000);

    const dropped = events.filter(
        (event) =>
            event.name === "PipelineReporter" &&
            event.ph === "b" &&
            event.pid === pid &&
            inWindow(event) &&
            (event.args?.frame_reporter as { state?: string } | undefined)
                ?.state === "STATE_DROPPED",
    ).length;

    const main = events.filter(
        (event) =>
            event.pid === pid &&
            event.tid === mainTid &&
            event.ph === "X" &&
            event.ts + (event.dur ?? 0) >= from &&
            event.ts <= to,
    );
    const longTasks = main.filter(
        (event) =>
            event.name === "RunTask" &&
            inWindow(event) &&
            (event.dur ?? 0) / 1000 >= LONG_TASK_MS,
    );

    // each piece of work goes to the presented frame it ends before: (previous draw, draw]
    const frames = draws.slice(1).map(() => emptySplit());
    const totals = emptySplit();
    const frameOf = (ts: number): Record<SplitKey, number> | undefined => {
        // first draw at or after ts
        let low = 0;
        let high = draws.length;
        while (low < high) {
            const mid = (low + high) >> 1;
            if ((draws[mid] as number) < ts) low = mid + 1;
            else high = mid;
        }
        return low === 0 ? undefined : frames[low - 1];
    };
    const add = (kind: SplitKey, ts: number, us: number) => {
        if (us <= 0 || ts < from || ts > to) return;
        const ms = us / 1000;
        totals[kind] += ms;
        const frame = frameOf(ts);
        if (frame) frame[kind] += ms;
    };
    for (const { event, self, kind } of selfTimes(main)) {
        add(kind, event.ts, self);
    }
    for (const event of events) {
        if (event.ph !== "X") continue;
        if (event.name === "RasterTask" && event.pid === pid) {
            add("raster", event.ts, event.dur ?? 0);
        } else if (event.name === "Display::DrawAndSwap") {
            add("gpu", event.ts, event.dur ?? 0);
        }
    }

    const windowMs = (to - from) / 1000;
    const split = Object.fromEntries(
        SPLIT_KEYS.map((key) => [
            key,
            distribution(frames.map((frame) => frame[key])),
        ]),
    ) as Record<SplitKey, Distribution>;
    const worstFrames = intervals
        .map((ms, i) => ({ ms: round(ms), ...(frames[i] as FrameSplit) }))
        .sort((a, b) => b.ms - a.ms)
        .slice(0, 5)
        .map((frame) => ({
            ...frame,
            ...Object.fromEntries(
                SPLIT_KEYS.map((key) => [key, round(frame[key])]),
            ),
        })) as ({ ms: number } & FrameSplit)[];
    return {
        windowMs: round(windowMs),
        presented: draws.length,
        fps: windowMs > 0 ? round((draws.length / windowMs) * 1000) : 0,
        frameMs: distribution(intervals),
        droppedFrames: dropped,
        missedVsyncs: intervals.reduce(
            (sum, ms) => sum + Math.max(0, Math.round(ms / VSYNC_MS) - 1),
            0,
        ),
        longTasks: {
            count: longTasks.length,
            totalMs: round(
                longTasks.reduce((sum, event) => sum + (event.dur ?? 0), 0) /
                    1000,
            ),
        },
        split,
        splitTotalMs: Object.fromEntries(
            SPLIT_KEYS.map((key) => [key, round(totals[key])]),
        ) as FrameSplit,
        worstFrames,
    };
}
