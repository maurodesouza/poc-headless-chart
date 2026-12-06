// Work no frame waits for, run in the page's idle time a slice at a time (Epic E): the hit test's
// deferred indexes, the canvas' density pyramid. Through the host (AGENTS.md rule 2), never a
// global: its `requestIdle` where the page has one, otherwise a frame and then a timer (so the
// first frame is painted first; a host with no timers waits a second frame) with a few
// milliseconds a slice.
import type { ChartHost } from "./chart-host.ts";

/** What idle work needs of a host: frames and a clock; idle callbacks and timers if it has them. */
export type IdleHost = Pick<ChartHost, "requestFrame" | "cancelFrame" | "now"> &
    Partial<
        Pick<
            ChartHost,
            "requestIdle" | "cancelIdle" | "setTimer" | "clearTimer"
        >
    >;

/** The least a slice may run, even when the browser says the idle period is over. */
const MIN_SLICE_MS = 4;
/** The most a slice runs: a frame must still fit after it. */
const MAX_SLICE_MS = 12;
/** A slice without the host's idle callback. */
const FALLBACK_SLICE_MS = 8;

/**
 * Runs `work` in slices until it returns true (done). `work` checks `stop()` as it goes and
 * returns false when it stopped early; it is called again in the next idle period. Returns the
 * cancel.
 */
export function runWhenIdle(
    host: IdleHost,
    work: (stop: () => boolean) => boolean,
): () => void {
    let cancelled = false;
    let idleId: number | undefined;
    let frameId: number | undefined;
    let timerId: number | undefined;
    const slice = (budgetMs: number) => {
        idleId = frameId = timerId = undefined;
        if (cancelled) return;
        const until =
            host.now() +
            Math.min(MAX_SLICE_MS, Math.max(MIN_SLICE_MS, budgetMs));
        if (!work(() => host.now() >= until)) next();
    };
    const next = () => {
        if (cancelled) return;
        if (host.requestIdle) {
            idleId = host.requestIdle((budget) =>
                slice(budget.timeRemaining()),
            );
            return;
        }
        frameId = host.requestFrame(() => {
            frameId = undefined;
            // after the frame's paint: a timer, or (a host without one) the next frame
            if (host.setTimer) {
                timerId = host.setTimer(() => slice(FALLBACK_SLICE_MS), 0);
            } else {
                frameId = host.requestFrame(() => slice(FALLBACK_SLICE_MS));
            }
        });
    };
    next();
    return () => {
        cancelled = true;
        if (idleId !== undefined) host.cancelIdle?.(idleId);
        if (frameId !== undefined) host.cancelFrame(frameId);
        if (timerId !== undefined) host.clearTimer?.(timerId);
    };
}
