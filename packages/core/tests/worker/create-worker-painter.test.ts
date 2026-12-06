// The worker painter: the page posts values once and a small frame per view change; the worker
// paints the same pixels as the canvas painter; one frame in flight, stale ones skipped; and a page
// without OffscreenCanvas (or without a worker) falls back to the canvas painter.
import { describe, expect, it } from "vitest";
import { createCanvasPainter } from "../../src/canvas/create-canvas-painter.ts";
import { parseCanvasColor } from "../../src/canvas/raster-points.ts";
import { createChartData } from "../../src/data/create-chart-data.ts";
import { dataExtentOf } from "../../src/data/data-extent-of.ts";
import { createChartEngine } from "../../src/engine/chart-engine.ts";
import { createChartModel } from "../../src/model/create-chart-model.ts";
import {
    createWorkerPainter,
    type WorkerCanvas,
} from "../../src/worker/create-worker-painter.ts";
import { serveWorkerPainter } from "../../src/worker/serve-worker-painter.ts";
import type { WorkerPainterHost } from "../../src/worker/worker-host.ts";
import type { ToWorker, WorkerPort } from "../../src/worker/worker-protocol.ts";
import { fakeCanvas, fakeCanvasHost } from "../fixtures/fake-canvas.ts";
import { createFakeHost, fakeElement, input } from "../fixtures/fake-host.ts";

const STYLE = {
    "--chart-series-a-color": "#ff0000",
    "--chart-series-b-color": "#0000ff",
    "--chart-point-size": "1",
    "--chart-unselected-opacity": "0.25",
};

type Listener = (event: { readonly data?: unknown }) => void;

/** Two ports whose messages wait in a queue until `flush` (a worker's asynchrony, by hand). */
function channel() {
    const queue: { to: Set<Listener>; data: unknown }[] = [];
    const page = new Set<Listener>();
    const worker = new Set<Listener>();
    const sent: ToWorker[] = [];
    const port = (own: Set<Listener>, other: Set<Listener>): WorkerPort => ({
        postMessage: (data) => {
            if (other === worker) sent.push(data as ToWorker);
            queue.push({ to: other, data });
        },
        addEventListener: (type, listener) => {
            if (type === "message") own.add(listener);
        },
        removeEventListener: (type, listener) => {
            if (type === "message") own.delete(listener);
        },
    });
    return {
        page: port(page, worker),
        worker: port(worker, page),
        sent,
        /** delivers every queued message, and the replies they cause */
        flush() {
            while (queue.length > 0) {
                const next = queue.shift();
                for (const listener of [...(next?.to ?? [])])
                    listener({ data: next?.data });
            }
        },
    };
}

function scatterChart(points: number) {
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
    let seed = 5;
    const next = () => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
    };
    for (const [id, centre] of [
        ["a", 40],
        ["b", 60],
    ] as const) {
        const x = new Float64Array(points).map(
            () => centre + (next() + next() - 1) * 30,
        );
        const y = new Float64Array(points).map(
            () => 50 + (next() + next() - 1) * 30,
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
    return { data, model, engine, fake, element };
}

function workerHost(): WorkerPainterHost {
    return {
        ...fakeCanvasHost({ ...STYLE }).host,
        parseColor: (value) => parseCanvasColor(value),
    };
}

/** The chart painted by the worker painter, over an in-process worker. */
function inWorker(points: number, options: { levelOfDetail?: boolean } = {}) {
    const chart = scatterChart(points);
    const pipe = channel();
    const surface = fakeCanvas({ pixels: true });
    serveWorkerPainter(pipe.worker);
    const page = Object.assign(fakeCanvas().canvas, {
        transferControlToOffscreen: () => surface.canvas,
    }) as WorkerCanvas;
    const painter = createWorkerPainter({
        engine: chart.engine,
        model: chart.model,
        data: chart.data,
        canvas: page,
        host: workerHost(),
        worker: () => pipe.page,
        ...options,
    });
    pipe.flush();
    const pixels = () =>
        (
            surface.named("putImageData").at(-1)?.args[0] as
                | { data: Uint8ClampedArray }
                | undefined
        )?.data ?? new Uint8ClampedArray();
    return { ...chart, pipe, surface, painter, pixels };
}

/** The same chart painted by the canvas painter on the main thread. */
function onMainThread(
    points: number,
    options: { levelOfDetail?: boolean } = {},
) {
    const chart = scatterChart(points);
    const canvas = fakeCanvas({ pixels: true });
    createCanvasPainter({
        engine: chart.engine,
        model: chart.model,
        canvas: canvas.canvas,
        host: fakeCanvasHost({ ...STYLE }).host,
        kind: "scatter",
        preview: false,
        ...options,
    });
    return (
        canvas.named("putImageData").at(-1)?.args[0] as
            | { data: Uint8ClampedArray }
            | undefined
    )?.data;
}

describe("the worker painter", () => {
    it("paints the canvas painter's pixels, with and without level of detail", () => {
        for (const levelOfDetail of [true, false]) {
            const worker = inWorker(15_000, { levelOfDetail });
            expect(worker.painter.get("paint-stats").mode).toBe("worker");
            expect(worker.painter.get("paint-stats").paints).toBe(1);
            const main = onMainThread(15_000, { levelOfDetail });
            expect(main).toBeDefined();
            expect(
                Buffer.from(worker.pixels()).equals(
                    Buffer.from(main ?? new Uint8ClampedArray()),
                ),
            ).toBe(true);
            expect(worker.painter.get("paint-stats").densityCells > 0).toBe(
                levelOfDetail,
            );
        }
    });

    it("posts the values once, then only frames of axis lines", () => {
        const { pipe, fake, element, data } = inWorker(1000);
        element.dispatchEvent(input("wheel", { clientX: 500, deltaY: -20 }));
        fake.frame();
        pipe.flush();
        element.dispatchEvent(input("wheel", { clientX: 500, deltaY: -20 }));
        fake.frame();
        pipe.flush();
        const kinds = pipe.sent.map((message) => message.type);
        expect(kinds.filter((kind) => kind === "canvas")).toHaveLength(1);
        expect(kinds.filter((kind) => kind === "series")).toHaveLength(2);
        expect(kinds.filter((kind) => kind === "frame")).toHaveLength(3);
        const frame = pipe.sent.at(-1);
        expect(frame?.type).toBe("frame");
        if (frame?.type === "frame") {
            expect(frame.frame.layers.map((layer) => layer.seriesId)).toEqual([
                "a",
                "b",
            ]);
            // an axis line, never projected points
            expect(Object.keys(frame.frame.layers[0]?.x ?? {})).toEqual([
                "d0",
                "p0",
                "a",
            ]);
        }
        // replacing a series' data posts its values again
        data.set(
            "a",
            { x: new Float64Array([1, 2]), y: new Float64Array([3, 4]) },
            { sorted: false },
        );
        pipe.flush();
        expect(
            pipe.sent.filter((message) => message.type === "series"),
        ).toHaveLength(3);
    });

    it("keeps one frame in flight and replaces a waiting one with the newest", () => {
        const { pipe, fake, element, painter } = inWorker(1000);
        for (let step = 0; step < 4; step++) {
            element.dispatchEvent(
                input("wheel", { clientX: 500, deltaY: -20 }),
            );
            fake.frame();
        }
        // the first step's frame is in flight, the other three replaced each other
        expect(
            pipe.sent.filter((message) => message.type === "frame"),
        ).toHaveLength(2);
        expect(painter.get("paint-stats").skipped).toBe(2);
        pipe.flush();
        const frames = pipe.sent.filter((message) => message.type === "frame");
        expect(frames).toHaveLength(3);
        expect(painter.get("paint-stats").paints).toBe(3);
    });

    it("fades the series with no selected point, as the canvas painter does", () => {
        const { pipe, model } = inWorker(100);
        model.run("selection.set", { points: [{ seriesId: "b", index: 0 }] });
        pipe.flush();
        const frame = pipe.sent.at(-1);
        expect(frame?.type === "frame" && frame.frame.layers).toEqual([
            expect.objectContaining({ seriesId: "a", opacity: 0.25 }),
            expect.objectContaining({ seriesId: "b", opacity: 1 }),
        ]);
    });

    it("stops sending frames, with the error in its stats, when a paint throws", () => {
        const { pipe, fake, element, painter, surface } = inWorker(100);
        expect(painter.get("paint-stats").error).toBeUndefined();
        const context = surface.canvas.getContext("2d") as unknown as {
            putImageData: () => void;
        };
        context.putImageData = () => {
            throw new Error("no pixels");
        };
        const frames = () =>
            pipe.sent.filter((message) => message.type === "frame").length;
        const before = frames();
        element.dispatchEvent(input("wheel", { clientX: 500, deltaY: -20 }));
        fake.frame();
        pipe.flush();
        // the worker answered the failed frame instead of leaving the page waiting
        expect(frames()).toBe(before + 1);
        expect(painter.get("paint-stats").error).toMatch(/no pixels/);
        element.dispatchEvent(input("wheel", { clientX: 500, deltaY: -20 }));
        fake.frame();
        pipe.flush();
        expect(frames()).toBe(before + 1);
    });

    it("stops waiting for a worker whose script failed, and stops sending", () => {
        const chart = scatterChart(100);
        const listeners = new Map<string, Set<Listener>>();
        const sent: ToWorker[] = [];
        let terminated = 0;
        const port: WorkerPort = {
            postMessage: (data) => sent.push(data as ToWorker),
            addEventListener: (type, listener) => {
                const own = listeners.get(type) ?? new Set();
                own.add(listener);
                listeners.set(type, own);
            },
            removeEventListener: (type, listener) =>
                listeners.get(type)?.delete(listener),
            terminate: () => {
                terminated += 1;
            },
        };
        const page = Object.assign(fakeCanvas().canvas, {
            transferControlToOffscreen: () => fakeCanvas().canvas,
        }) as WorkerCanvas;
        const painter = createWorkerPainter({
            engine: chart.engine,
            model: chart.model,
            data: chart.data,
            canvas: page,
            host: workerHost(),
            worker: () => port,
        });
        const frames = () =>
            sent.filter((message) => message.type === "frame").length;
        expect(frames()).toBe(1);
        for (const listener of listeners.get("error") ?? [])
            listener({ data: undefined });
        expect(painter.get("paint-stats").error).toMatch(/worker failed/);
        chart.element.dispatchEvent(
            input("wheel", { clientX: 500, deltaY: -20 }),
        );
        chart.fake.frame();
        expect(frames()).toBe(1);
        painter.destroy();
        expect(terminated).toBe(1);
        expect(listeners.get("error")?.size).toBe(0);
    });

    it("stops the worker it started when the canvas cannot be transferred", () => {
        const chart = scatterChart(100);
        const canvas = fakeCanvas({ pixels: true });
        let terminated = 0;
        const page = Object.assign(canvas.canvas, {
            transferControlToOffscreen: () => {
                throw new Error("already has a context");
            },
        }) as WorkerCanvas;
        const painter = createWorkerPainter({
            engine: chart.engine,
            model: chart.model,
            data: chart.data,
            canvas: page,
            host: workerHost(),
            worker: () => ({
                ...channel().page,
                terminate: () => {
                    terminated += 1;
                },
            }),
        });
        expect(terminated).toBe(1);
        expect(painter.get("paint-stats").mode).toBe("main-thread");
        expect(canvas.named("putImageData")).toHaveLength(1);
        painter.destroy();
    });

    it("falls back to the canvas painter without OffscreenCanvas or without a worker", () => {
        for (const variant of ["no-offscreen", "no-worker"] as const) {
            const chart = scatterChart(100);
            const canvas = fakeCanvas({ pixels: true });
            const started: string[] = [];
            const page =
                variant === "no-offscreen"
                    ? canvas.canvas
                    : (Object.assign(canvas.canvas, {
                          transferControlToOffscreen: () => {
                              throw new Error("not transferred");
                          },
                      }) as WorkerCanvas);
            const painter = createWorkerPainter({
                engine: chart.engine,
                model: chart.model,
                data: chart.data,
                canvas: page,
                host: workerHost(),
                worker: () => {
                    started.push(variant);
                    return undefined;
                },
            });
            expect(painter.get("paint-stats").mode).toBe("main-thread");
            expect(painter.get("paint-stats").paints).toBeGreaterThan(0);
            expect(canvas.named("putImageData")).toHaveLength(1);
            // no worker is started where the canvas cannot be transferred
            expect(started).toEqual(
                variant === "no-offscreen" ? [] : ["no-worker"],
            );
            painter.destroy();
        }
    });
});
