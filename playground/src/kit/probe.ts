// What the performance harness (e2e/src/perf) reads from a page: the first render's time, and
// the per-frame split between the chart core and React's render and commit. Every scenario and
// both baselines mark the same way, so their numbers compare.

/** One frame of a chart: how long the core's view took, and the whole render up to commit. */
export interface FrameSample {
    readonly coreMs: number;
    readonly totalMs: number;
}

declare global {
    interface Window {
        /** set by the scenario: ms since navigation start when the chart first painted */
        __pocFirstRender?: number;
        /** per-frame samples, appended while the harness records */
        __pocFrames?: FrameSample[];
    }
}

export const probe = {
    /** marks the first render (after the next paint), once per page */
    firstRender: (): void => {
        if (window.__pocFirstRender !== undefined) {
            return;
        }
        requestAnimationFrame(() => {
            window.__pocFirstRender ??= performance.now();
        });
    },
    /** records one frame's split */
    frame: (sample: FrameSample): void => {
        window.__pocFrames?.push(sample);
    },
};
