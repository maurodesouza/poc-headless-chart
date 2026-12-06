// The probe the perf harness reads (the playground's twin: playground/src/kit/probe.ts): the
// first render's time after the chart's first paint, and the load marks (Epic E): the first frame
// with points drawn, and the fully drawn chart (ECharts' `finished`, after its progressive
// frames).
declare global {
    interface Window {
        __pocFirstRender?: number;
        __pocFirstPoints?: number;
        __pocFullyDrawn?: number;
        __pocFrames?: { coreMs: number; totalMs: number }[];
    }
}

/** `now` after the next frame, once per page. */
function markAfterPaint(
    key: "__pocFirstRender" | "__pocFirstPoints" | "__pocFullyDrawn",
): void {
    if (window[key] !== undefined) return;
    requestAnimationFrame(() => {
        window[key] ??= performance.now();
    });
}

export const probe = {
    /** marks the first render (after the next paint), once per page */
    firstRender: (): void => markAfterPaint("__pocFirstRender"),
    /** the first frame that drew points */
    firstPoints: (): void => markAfterPaint("__pocFirstPoints"),
    /** every point drawn (the last progressive frame) */
    fullyDrawn: (): void => markAfterPaint("__pocFullyDrawn"),
    /** wires an ECharts instance: its first `rendered` frame has points, `finished` is the end */
    echarts: (chart: {
        on(event: "rendered" | "finished", handler: () => void): void;
    }): void => {
        chart.on("rendered", () => probe.firstPoints());
        chart.on("finished", () => {
            probe.firstRender();
            probe.firstPoints();
            probe.fullyDrawn();
        });
    },
};
