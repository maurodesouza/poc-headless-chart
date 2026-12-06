// The worker side of the worker painter: it keeps each series' values, and for each frame message
// projects the points through the frame's axis lines, writes them into one pixel buffer of the
// plot (`rasterScatterLayers`, the canvas painter's own raster) and puts it on its
// `OffscreenCanvas`. Its scope is injected (the app's worker script passes `self`), never reached
// as a global (AGENTS.md rule 2).
import type {
    CanvasDrawingContext,
    OffPageCanvas,
} from "../canvas/canvas-host.ts";
import {
    rasterScatterLayers,
    type ScatterLayer,
} from "../canvas/raster-scatter-layers.ts";
import type { DensityGrid } from "../density/density-grid.ts";
import type {
    ToWorker,
    WorkerFrame,
    WorkerPainted,
    WorkerPort,
} from "./worker-protocol.ts";

export interface ServeWorkerPainterOptions {
    /** a clock in ms for the paint times; default `Date.now` */
    readonly now?: () => number;
}

interface Values {
    readonly x: Float64Array;
    readonly y: Float64Array;
    readonly length: number;
    /** the projected points, reused frame after frame */
    points: Float32Array;
}

/** Serves one painter's canvas on a worker scope; returns the cleanup. */
export function serveWorkerPainter(
    scope: WorkerPort,
    options: ServeWorkerPainterOptions = {},
): () => void {
    const now = options.now ?? Date.now;
    const values = new Map<string, Values>();
    let canvas: OffPageCanvas | undefined;
    let context: CanvasDrawingContext | null = null;
    let image: ImageData | undefined;
    let grid: DensityGrid | undefined;

    const paint = (frame: WorkerFrame): WorkerPainted => {
        const started = now();
        let points = 0;
        let densityCells = 0;
        if (canvas && context) {
            if (canvas.width !== frame.width) canvas.width = frame.width;
            if (canvas.height !== frame.height) canvas.height = frame.height;
            context.setTransform(1, 0, 0, 1, 0, 0);
            context.clearRect(0, 0, frame.width, frame.height);
            const { plot, scaleX, scaleY } = frame;
            const x = Math.round(plot.x * scaleX);
            const y = Math.round(plot.y * scaleY);
            const width = Math.round((plot.x + plot.width) * scaleX) - x;
            const height = Math.round((plot.y + plot.height) * scaleY) - y;
            if (width > 0 && height > 0) {
                if (image?.width === width && image.height === height) {
                    image.data.fill(0);
                } else {
                    image = context.createImageData(width, height);
                }
                const layers: ScatterLayer[] = [];
                for (const layer of frame.layers) {
                    const own = values.get(layer.seriesId);
                    if (!own) continue;
                    const { x: lineX, y: lineY } = layer;
                    const projected = own.points;
                    for (let i = 0; i < own.length; i++) {
                        projected[2 * i] =
                            lineX.p0 +
                            lineX.a * ((own.x[i] as number) - lineX.d0);
                        projected[2 * i + 1] =
                            lineY.p0 +
                            lineY.a * ((own.y[i] as number) - lineY.d0);
                    }
                    points += own.length;
                    layers.push({
                        points: projected,
                        length: own.length,
                        color: layer.color,
                        opacity: layer.opacity,
                        size: layer.size,
                        shape: layer.shape,
                    });
                }
                const drawn = rasterScatterLayers(
                    { x, y, width, height, pixels: image.data },
                    layers,
                    scaleX,
                    scaleY,
                    frame.levelOfDetail,
                    grid,
                );
                grid = drawn.grid;
                densityCells = drawn.densityCells;
                context.putImageData(image, x, y);
            }
        }
        return {
            type: "painted",
            id: frame.id,
            paintMs: now() - started,
            points,
            densityCells,
        };
    };

    const onMessage = (event: { readonly data?: unknown }) => {
        const message = event.data as ToWorker;
        switch (message.type) {
            case "canvas":
                canvas = message.canvas;
                context = canvas.getContext("2d");
                image = undefined;
                return;
            case "series":
                values.set(message.seriesId, {
                    x: message.x,
                    y: message.y,
                    length: message.length,
                    points: new Float32Array(2 * message.length),
                });
                return;
            case "drop":
                values.delete(message.seriesId);
                return;
            case "frame":
                // always answer, or the page waits for this frame for good
                try {
                    scope.postMessage(paint(message.frame));
                } catch (error) {
                    scope.postMessage({
                        type: "painted",
                        id: message.frame.id,
                        paintMs: 0,
                        points: 0,
                        densityCells: 0,
                        error: String(error),
                    } satisfies WorkerPainted);
                }
                return;
        }
    };
    scope.addEventListener("message", onMessage);
    return () => scope.removeEventListener("message", onMessage);
}
