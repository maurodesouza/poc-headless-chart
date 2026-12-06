// The messages between the worker painter (on the page) and its worker: the canvas once, each
// series' values once (and again when the data is replaced), then one small frame message per
// paint: the axes' lines, the plot, the backing store and each series' look. The worker projects
// and rasters; the page never sends projected points.
import type { AxisLine } from "../canvas/axis-line.ts";
import type { OffPageCanvas } from "../canvas/canvas-host.ts";
import type { Rgba } from "../canvas/raster-points.ts";
import type { PointShape } from "../canvas/read-chart-tokens.ts";

/** The end of a message channel: a `Worker` on the page, the worker's own scope inside it. */
export interface WorkerPort {
    postMessage(message: unknown, transfer?: Transferable[]): void;
    /** "error" and "messageerror" come from a `Worker` (its script failed, a message could not be read) */
    addEventListener(
        type: "message" | "error" | "messageerror",
        listener: (event: { readonly data?: unknown }) => void,
    ): void;
    removeEventListener(
        type: "message" | "error" | "messageerror",
        listener: (event: { readonly data?: unknown }) => void,
    ): void;
    /** stops the worker (a `Worker` has it; the painter calls it on destroy) */
    terminate?(): void;
}

/** One series' look and axes in a frame. */
export interface WorkerLayer {
    readonly seriesId: string;
    readonly x: AxisLine;
    readonly y: AxisLine;
    readonly color: Rgba;
    readonly opacity: number;
    readonly size: number;
    readonly shape: PointShape;
}

export interface WorkerFrame {
    readonly id: number;
    /** the backing store, device pixels, and its device pixels per CSS pixel */
    readonly width: number;
    readonly height: number;
    readonly scaleX: number;
    readonly scaleY: number;
    /** the plot, CSS pixels */
    readonly plot: {
        readonly x: number;
        readonly y: number;
        readonly width: number;
        readonly height: number;
    };
    readonly levelOfDetail: boolean;
    readonly layers: readonly WorkerLayer[];
}

export type ToWorker =
    | { readonly type: "canvas"; readonly canvas: OffPageCanvas }
    | {
          readonly type: "series";
          readonly seriesId: string;
          readonly x: Float64Array;
          readonly y: Float64Array;
          readonly length: number;
      }
    | { readonly type: "drop"; readonly seriesId: string }
    | { readonly type: "frame"; readonly frame: WorkerFrame };

export interface WorkerPainted {
    readonly type: "painted";
    readonly id: number;
    /** the worker's time for the frame (projection, raster, put), ms */
    readonly paintMs: number;
    readonly points: number;
    readonly densityCells: number;
    /** set when the paint threw: the page stops sending frames */
    readonly error?: string;
}
