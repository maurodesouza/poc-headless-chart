// A canvas painter over two clusters of square scatter points on a 200 × 100 plot (at x 400–600,
// y 150–250 of the canvas), for the big-scatter paths (Epic E, F).
import type {
    CanvasHost,
    OffPageCanvas,
} from "../../src/canvas/canvas-host.ts";
import {
    type CanvasPainterOptions,
    createCanvasPainter,
} from "../../src/canvas/create-canvas-painter.ts";
import { createChartData } from "../../src/data/create-chart-data.ts";
import { dataExtentOf } from "../../src/data/data-extent-of.ts";
import { createChartEngine } from "../../src/engine/chart-engine.ts";
import { createChartModel } from "../../src/model/create-chart-model.ts";
import { fakeCanvas, fakeCanvasHost } from "./fake-canvas.ts";
import { createFakeHost, fakeElement } from "./fake-host.ts";

export interface ScatterPainterOptions
    extends Partial<
        Pick<CanvasPainterOptions, "progressive" | "stepPoints" | "preview">
    > {
    /** the painter's clock moves this much per read (its chunk budget runs out) */
    readonly tick?: number;
    /** the host makes off-page canvases (the preview's copy, the blend) */
    readonly surfaces?: boolean;
    /** the page asks for reduced motion */
    readonly reducedMotion?: boolean;
}

/** Two clusters of `points` square points each (1 px), seeded. */
export function scatterPainter(
    points: number,
    options: ScatterPainterOptions = {},
) {
    const data = createChartData();
    const model = createChartModel(
        {
            version: 1,
            axes: [
                { id: "x", dimension: "x", scale: "linear" },
                { id: "y", dimension: "y", scale: "linear" },
            ],
            series: [
                { id: "a", kind: "scatter", xAxisId: "x", yAxisId: "y" },
                { id: "b", kind: "scatter", xAxisId: "x", yAxisId: "y" },
            ],
        },
        { extentOf: dataExtentOf(data) },
    );
    let seed = 3;
    const next = () => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
    };
    for (const [id, centre] of [
        ["a", 40],
        ["b", 60],
    ] as const) {
        const x = new Float64Array(points).map(
            () => centre + (next() + next() + next() - 1.5) * 30,
        );
        const y = new Float64Array(points).map(
            () => 50 + (next() + next() + next() - 1.5) * 30,
        );
        data.set(id, { x, y }, { sorted: false });
    }
    const fake = createFakeHost();
    const engine = createChartEngine({ model, data, host: fake.host });
    engine.adapter.setLayout({
        insets: { top: 150, bottom: 150, start: 400, end: 400 },
    });
    const element = fakeElement();
    engine.adapter.attach(element);
    const canvas = fakeCanvas({ pixels: true });
    const page = fakeCanvasHost({
        "--chart-series-a-color": "#ff0000",
        "--chart-series-b-color": "#0000ff",
        "--chart-point-size": "1",
    });
    let time = 0;
    const surfaces: ReturnType<typeof fakeCanvas>[] = [];
    const host: CanvasHost = {
        ...page.host,
        now: () => {
            time += options.tick ?? 0;
            return time;
        },
        ...(options.surfaces
            ? {
                  createCanvas: (width: number, height: number) => {
                      const surface = fakeCanvas({ pixels: true });
                      surface.canvas.width = width;
                      surface.canvas.height = height;
                      surfaces.push(surface);
                      return surface.canvas as unknown as OffPageCanvas;
                  },
              }
            : {}),
        ...(options.reducedMotion !== undefined
            ? { reducedMotion: () => options.reducedMotion as boolean }
            : {}),
    };
    const painter = createCanvasPainter({
        engine,
        model,
        data,
        canvas: canvas.canvas,
        host,
        ...(options.progressive !== undefined
            ? { progressive: options.progressive }
            : {}),
        ...(options.stepPoints !== undefined
            ? { stepPoints: options.stepPoints }
            : {}),
        ...(options.preview !== undefined ? { preview: options.preview } : {}),
    });
    /** the last pixels put on the canvas (the plot's region) */
    const pixels = () =>
        Buffer.from(
            (
                canvas.named("putImageData").at(-1)?.args[0] as
                    | { data: Uint8ClampedArray }
                    | undefined
            )?.data ?? new Uint8ClampedArray(),
        );
    /** runs the canvas' frames until nothing is pending or blending (at most `limit`) */
    const settle = (limit = 100) => {
        for (let i = 0; i < limit; i++) {
            const stats = painter.get("paint-stats");
            if (!stats.pending && !stats.blending && i > 2) return;
            page.frame();
        }
    };
    return {
        model,
        data,
        engine,
        painter,
        page,
        fake,
        element,
        canvas,
        pixels,
        settle,
        surfaces,
        /** moves the painter's clock */
        advance: (ms: number) => {
            time += ms;
        },
    };
}
