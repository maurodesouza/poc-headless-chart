// What a measured page exposes to the harness (playground/src/kit/probe.ts, baseline/src/kit/probe.ts).
// The chart's engine and painter are typed here by the few keys the tests read: the e2e package
// does not depend on the chart packages.

/** One chart frame: the core's view time, the canvas paint (if any) and the whole frame. */
export interface FrameSample {
    readonly coreMs: number;
    readonly paintMs?: number;
    readonly totalMs: number;
}

/** The engine, as the tests read it. */
export interface ExposedEngine {
    get(key: "view"): {
        readonly series: readonly {
            readonly seriesId: string;
            readonly points: Float32Array;
            readonly length: number;
        }[];
    };
    get(key: "view-stats"): { readonly computeMs: number };
    run(action: "hover-at", payload: { x: number; y: number }): unknown;
    run(action: "clear-hover"): unknown;
}

/** The canvas painter, as the tests read it. */
export interface ExposedPainter {
    get(key: "paint-stats"): {
        readonly paintMs: number;
        readonly tokenMs: number;
        readonly paints: number;
        readonly tokenReads: number;
        readonly rasterPoints: number;
    };
}

declare global {
    interface Window {
        __pocFirstRender?: number;
        __pocFrames?: FrameSample[];
        __pocChart?: {
            readonly engine: ExposedEngine;
            readonly painter?: ExposedPainter | null;
        };
    }
}
