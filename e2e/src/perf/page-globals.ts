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
        /** a layout's marks (Q8 families) */
        readonly layout?: {
            readonly marks: readonly {
                readonly part?: string;
                readonly index: number;
                readonly x: number;
                readonly y: number;
            }[];
        };
    };
    get(key: "view-stats"): {
        readonly computeMs: number;
        readonly computations: number;
        /** layouts run (Epic G): a viewport step on a buffer layout runs none */
        readonly layoutRuns?: number;
    };
    run(action: "hover-at", payload: { x: number; y: number }): unknown;
    run(action: "clear-hover"): unknown;
    is(key: "hit-ready" | "zooming" | "panning"): boolean;
}

/** The model, as the tests read it. */
export interface ExposedModel {
    run(
        command: "viewport.zoom",
        payload: { axisId: string; domain: readonly [number, number] },
        options?: { transient?: boolean; meta?: Record<string, unknown> },
    ): { ok: boolean };
    check(
        command: "viewport.zoom",
        payload: { axisId: string; domain: readonly [number, number] },
    ): { ok: boolean };
    dispatch(
        envelope: unknown,
        options?: { transient?: boolean },
    ): { ok: boolean; error?: { code: string } };
    get(key: "viewport"): Readonly<Record<string, readonly [number, number]>>;
    /** the whole state: a 3D scene's or a globe's camera (Q8) */
    get(key: "chart-state"): {
        readonly camera?: {
            readonly yaw: number;
            readonly pitch: number;
            readonly distance: number;
        };
        readonly selection: readonly unknown[];
    };
    get(key: "pinned"): readonly unknown[];
    use(
        middleware: (context: unknown, next: () => unknown) => unknown,
    ): () => void;
    subscribe(listener: (event: unknown) => void): () => void;
}

/** The canvas painter, as the tests read it. */
export interface ExposedPainter {
    get(key: "paint-stats"): {
        readonly paintMs: number;
        readonly tokenMs: number;
        readonly paints: number;
        readonly tokenReads: number;
        readonly rasterPoints: number;
        readonly previews: number;
        readonly previewing: boolean;
        readonly densityCells: number;
        /** big scatter (Epic E): an exact frame under way, and the pyramid's gesture frames */
        readonly pending?: boolean;
        readonly pyramidFrames?: number;
        /** big scatter (Epic F): gesture steps from the points, and the blend */
        readonly exactSteps?: number;
        readonly sampledSteps?: number;
        readonly fallbackSteps?: number;
        readonly stepPoints?: number;
        readonly stepPointsTotal?: number;
        readonly sampleLevel?: number;
        readonly stepBudget?: number;
        readonly stepsReady?: boolean;
        readonly blending?: boolean;
        readonly blends?: number;
        /** the marks painter's (Q8): marks drawn */
        readonly marks?: number;
        /** the 3D scene painter's (Q8): WebGL2 present, uploads */
        readonly supported?: boolean;
        readonly uploads?: number;
    };
}

declare global {
    interface Window {
        __pocFirstRender?: number;
        __pocFrames?: FrameSample[];
        /** live-feed: each tick's `data.set` and each view it invalidated, ms */
        __pocFeed?: { setMs: number[]; viewMs: number[]; ticks: number };
        __pocChart?: {
            readonly engine: ExposedEngine;
            readonly model?: ExposedModel;
            readonly painter?: ExposedPainter | null;
        };
    }
}
