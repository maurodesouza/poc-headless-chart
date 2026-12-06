// Epic E (#28): the canvas' big-scatter path. The exact frame is painted a chunk of points per
// frame and equals the direct paint; gesture steps are drawn from the density pyramid once it is
// built, and the frame settles on the exact one when the gesture rests.
import { describe, expect, it } from "vitest";
import type { CanvasHost } from "../../src/canvas/canvas-host.ts";
import {
    type CanvasPainterOptions,
    createCanvasPainter,
} from "../../src/canvas/create-canvas-painter.ts";
import { createChartData } from "../../src/data/create-chart-data.ts";
import { dataExtentOf } from "../../src/data/data-extent-of.ts";
import { createChartEngine } from "../../src/engine/chart-engine.ts";
import { createChartModel } from "../../src/model/create-chart-model.ts";
import { fakeCanvas, fakeCanvasHost } from "../fixtures/fake-canvas.ts";
import { createFakeHost, fakeElement, input } from "../fixtures/fake-host.ts";

/** Two clusters of `points` square points each, on a 200 × 100 plot. */
function setup(
    points: number,
    options: Partial<Pick<CanvasPainterOptions, "progressive">> & {
        /** the painter's clock moves this much per read (its chunk budget runs out) */
        tick?: number;
    } = {},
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
    const host: CanvasHost = {
        ...page.host,
        now: () => {
            time += options.tick ?? 0;
            return time;
        },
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
    });
    const pixels = () =>
        Buffer.from(
            (
                canvas.named("putImageData").at(-1)?.args[0] as
                    | { data: Uint8ClampedArray }
                    | undefined
            )?.data ?? new Uint8ClampedArray(),
        );
    return { model, engine, painter, page, fake, element, canvas, pixels };
}

describe("the canvas' progressive scatter", () => {
    it("paints the exact frame a chunk per frame, showing the points as they come, equal to the direct paint", () => {
        const direct = setup(60_000, { progressive: false });
        expect(direct.painter.get("paint-stats").pending).toBe(false);
        const chunked = setup(60_000, { progressive: 20_000, tick: 10 });
        // the first frame has the first chunk's points, and more is to come
        const first = chunked.painter.get("paint-stats");
        expect(first.pending).toBe(true);
        expect(first.rasterPoints).toBeGreaterThan(0);
        expect(first.rasterPoints).toBeLessThan(120_000);
        let frames = 0;
        while (chunked.painter.get("paint-stats").pending && frames < 50) {
            chunked.page.frame();
            frames++;
        }
        expect(frames).toBeGreaterThan(1);
        const done = chunked.painter.get("paint-stats");
        expect(done.pending).toBe(false);
        expect(done.rasterPoints).toBe(120_000);
        expect(chunked.pixels().equals(direct.pixels())).toBe(true);
    });

    it("stays on the direct paint below its threshold, or with `progressive: false`", () => {
        const small = setup(60_000, { progressive: 1_000_000, tick: 10 });
        expect(small.painter.get("paint-stats").pending).toBe(false);
        expect(small.painter.get("paint-stats").rasterPoints).toBe(120_000);
    });

    it("draws gesture steps from the pyramid, then settles on the exact frame", () => {
        const chunked = setup(60_000, { progressive: 20_000 });
        // the exact frame (the fake clock does not move: one chunk), then the pyramid in idle time
        chunked.page.frame();
        chunked.page.frame();
        chunked.page.frame();
        expect(chunked.painter.get("paint-stats").pending).toBe(false);
        const wheel = () =>
            chunked.element.dispatchEvent(
                input("wheel", { clientX: 500, clientY: 200, deltaY: -40 }),
            );
        for (let step = 0; step < 5; step++) {
            wheel();
            chunked.fake.frame();
        }
        const during = chunked.painter.get("paint-stats");
        expect(during.pyramidFrames).toBe(5);
        expect(during.previewing).toBe(true);
        expect(during.pending).toBe(false);
        // the gesture rests: the exact frame at the view it ended on
        chunked.fake.advance(200);
        for (let i = 0; i < 5; i++) chunked.page.frame();
        const settled = chunked.painter.get("paint-stats");
        expect(settled.previewing).toBe(false);
        expect(settled.pending).toBe(false);
        // the same picture as a direct paint at that view
        const direct = setup(60_000, { progressive: false });
        direct.model.run("viewport.zoom", {
            axisId: "x",
            domain: chunked.model.get("viewport").x as [number, number],
        });
        expect(chunked.pixels().equals(direct.pixels())).toBe(true);
    });

    it("shows the new view's pyramid frame at once on a change outside a gesture, then settles exact", () => {
        const chunked = setup(60_000, { progressive: 20_000, tick: 10 });
        // the exact frame, then the pyramid in idle time (a slice a frame or two)
        for (let i = 0; i < 100; i++) chunked.page.frame();
        expect(chunked.painter.get("paint-stats").pending).toBe(false);
        const before = chunked.pixels();
        const puts = chunked.canvas.named("putImageData").length;
        // a viewport command (a reset, a key): not a gesture step
        chunked.model.run("viewport.zoom", { axisId: "x", domain: [30, 70] });
        const now = chunked.painter.get("paint-stats");
        expect(now.pending).toBe(true);
        expect(now.pyramidFrames).toBe(1);
        expect(chunked.canvas.named("putImageData").length).toBe(puts + 1);
        expect(chunked.pixels().equals(before)).toBe(false);
        for (let i = 0; i < 20; i++) chunked.page.frame();
        expect(chunked.painter.get("paint-stats").pending).toBe(false);
        const direct = setup(60_000, { progressive: false });
        direct.model.run("viewport.zoom", { axisId: "x", domain: [30, 70] });
        expect(chunked.pixels().equals(direct.pixels())).toBe(true);
    });

    it("cancels the exact frame under way when the paint function takes over", () => {
        const chunked = setup(60_000, { progressive: 20_000, tick: 10 });
        expect(chunked.painter.get("paint-stats").pending).toBe(true);
        chunked.painter.run("set-paint", { paint: () => {} });
        const puts = chunked.canvas.named("putImageData").length;
        for (let i = 0; i < 20; i++) chunked.page.frame();
        // no chunk of the token-mode frame lands over the paint function's
        expect(chunked.canvas.named("putImageData").length).toBe(puts);
    });
});
