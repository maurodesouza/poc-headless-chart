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
        /** points the last paint drew (WebGL, worker; the canvas' progressive paint) */
        readonly points?: number;
        /** the canvas' points written as pixels */
        readonly rasterPoints?: number;
        /** work left for a frame to come (a chunked upload, a progressive paint) */
        readonly pending?: boolean;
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
        /** the load marks (Epic E): the first frame with points, every point drawn, hover ready */
        __pocFirstPoints?: number;
        __pocFullyDrawn?: number;
        __pocHitReady?: number;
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
    /**
     * The load marks, read on every frame until all are set: the first frame whose paint drew
     * points, the first with nothing left to draw, and the hit test ready (its deferred index).
     */
    load: (state: {
        readonly points: number;
        readonly pending: boolean;
        readonly hitReady: boolean;
    }): boolean => {
        const now = performance.now();
        if (state.points > 0) {
            window.__pocFirstPoints ??= now;
            if (!state.pending) window.__pocFullyDrawn ??= now;
        }
        if (state.hitReady) window.__pocHitReady ??= now;
        return (
            window.__pocFullyDrawn !== undefined &&
            window.__pocHitReady !== undefined
        );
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
