// The probe the perf harness reads (the playground's twin: playground/src/kit/probe.ts): the
// first render's time, after the chart's first paint.
declare global {
    interface Window {
        __pocFirstRender?: number;
        __pocFrames?: { coreMs: number; totalMs: number }[];
    }
}

export const probe = {
    /** marks the first render (after the next paint), once per page */
    firstRender: (): void => {
        if (window.__pocFirstRender !== undefined) return;
        requestAnimationFrame(() => {
            window.__pocFirstRender ??= performance.now();
        });
    },
};
