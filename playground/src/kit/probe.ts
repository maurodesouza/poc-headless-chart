import type { ChartEngine, ChartModel } from "@poc/chart-react";

// What the performance harness (e2e/src/perf) reads from a page: the first render's time, and
// the per-frame split between the chart core and React's render and commit. Every scenario and
// both baselines mark the same way, so their numbers compare.

/**
 * One frame of a chart: how long the core's view took, the canvas paint when the chart has one,
 * and the whole frame from the command to React's commit (core, paint and React together).
 */
export interface FrameSample {
    readonly coreMs: number;
    readonly paintMs?: number;
    readonly totalMs: number;
}

/** A painter's side the harness reads: the canvas, WebGL and worker painters all have it. */
export interface ProbedPainter {
    get(key: "paint-stats"): {
        readonly paints: number;
        readonly paintMs: number;
    };
    run(action: "repaint" | "refresh-tokens"): unknown;
}

/** What a scenario hands the harness for in-page measurements (hit-testing, theme repaint). */
export interface ExposedChart {
    readonly engine: ChartEngine;
    readonly model?: ChartModel;
    readonly painter?: ProbedPainter | null;
}

declare global {
    interface Window {
        /** set by the scenario: ms since navigation start when the chart first painted */
        __pocFirstRender?: number;
        /** per-frame samples, appended while the harness records */
        __pocFrames?: FrameSample[];
        /** the measured chart's engine and painter */
        __pocChart?: ExposedChart;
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
    /** hands the chart to the harness */
    expose: (chart: ExposedChart): void => {
        window.__pocChart = chart;
    },
    /** records one frame's split */
    frame: (sample: FrameSample): void => {
        window.__pocFrames?.push(sample);
    },
};
