import { describe, expect, it } from "vitest";
import {
    createCanvasPainter,
    type PaintMark,
    type PaintState,
} from "../../src/canvas/create-canvas-painter.ts";
import { createChartData } from "../../src/data/create-chart-data.ts";
import { dataExtentOf } from "../../src/data/data-extent-of.ts";
import { createChartEngine } from "../../src/engine/chart-engine.ts";
import { createChartModel } from "../../src/model/create-chart-model.ts";
import { createFixture } from "../fixtures/chart.ts";
import { fakeCanvas, fakeCanvasHost } from "../fixtures/fake-canvas.ts";
import { createFakeHost, fakeElement, input } from "../fixtures/fake-host.ts";

const INSETS = { top: 10, bottom: 30, start: 50, end: 10 };
const STYLE = {
    "--chart-series-a-color": "red",
    "--chart-series-b-color": "green",
    "--chart-series-c-color": "blue",
};

/** The fixture's engine (1000 × 400, attached) and a painter over a fake canvas. */
function setup(options: { paint?: boolean } = {}) {
    const { model, data } = createFixture();
    const fake = createFakeHost();
    const engine = createChartEngine({ model, data, host: fake.host });
    engine.adapter.setLayout({ insets: INSETS });
    const element = fakeElement();
    engine.adapter.attach(element);
    const canvasHost = fakeCanvasHost({ ...STYLE });
    const canvas = fakeCanvas();
    const painted: { mark: PaintMark; state: PaintState }[] = [];
    const painter = createCanvasPainter({
        engine,
        model,
        canvas: canvas.canvas,
        host: canvasHost.host,
        ...(options.paint
            ? {
                  paint: (_context, mark, state) => {
                      painted.push({ mark, state });
                  },
              }
            : {}),
    });
    return {
        model,
        data,
        engine,
        fake,
        element,
        canvasHost,
        canvas,
        painter,
        painted,
    };
}

describe("the canvas painter", () => {
    it("sizes the backing store to the view times the pixel ratio, and draws each series", () => {
        const { canvas, painter } = setup();
        expect(canvas.canvas.width).toBe(1000);
        expect(canvas.canvas.height).toBe(400);
        // two lines and an area's line stroked, the area filled
        expect(canvas.named("stroke")).toHaveLength(3);
        expect(canvas.named("fill")).toHaveLength(1);
        expect(canvas.named("stroke").map((call) => call.strokeStyle)).toEqual([
            "red",
            "green",
            "blue",
        ]);
        // clipped to the plot, in CSS pixels
        expect(canvas.named("rect")[0]?.args).toEqual([50, 10, 940, 360]);
        expect(canvas.named("setTransform").at(-1)?.args).toEqual([
            1, 0, 0, 1, 0, 0,
        ]);
        expect(painter.get("paint-stats").paints).toBe(1);
    });

    it("draws the view's own pixels: the same points the SVG renderer's path goes through", () => {
        const { engine, painted } = setup({ paint: true });
        const view = engine.get("view");
        expect(painted.map((entry) => entry.mark.seriesId)).toEqual([
            "a",
            "b",
            "c",
        ]);
        expect(painted[0]?.mark.points).toBe(view.series[0]?.points);
        expect(painted[0]?.mark.length).toBe(view.series[0]?.length);
        // the area's base: zero clamped into the y domain, in pixels
        const y = view.axisBy.y;
        if (!y || y.scale.kind === "band") throw new Error("no y");
        expect(painted[2]?.mark.baseline).toBeCloseTo(y.scale.map(0), 6);
        expect(painted[0]?.state.tokens.color).toBe("red");
        expect(painted[0]?.state.plot).toBe(view.plot);
    });

    it("repaints in the same turn as a zoom commits, before any frame runs", () => {
        const { model, canvasHost, painter, fake, element } = setup();
        model.run(
            "viewport.zoom",
            { axisId: "x", factor: 0.5, around: 500_000 },
            { transient: true },
        );
        expect(painter.get("paint-stats").paints).toBe(2);
        expect(canvasHost.pendingFrames()).toBe(0);
        // a wheel step: committed in the engine's frame, painted in it
        element.dispatchEvent(input("wheel", { clientX: 500, deltaY: -100 }));
        fake.frame();
        expect(painter.get("paint-stats").paints).toBe(3);
    });

    it("does not repaint for a hover, nor for a commit that changes nothing drawn", () => {
        const { engine, model, painter } = setup();
        engine.run("hover-at", { x: 400, y: 200 });
        model.run("brush.set", { axisId: "x", range: [1000, 5000] });
        expect(painter.get("paint-stats").paints).toBe(1);
    });

    it("reads the tokens once, and again only on a theme change, painted on the next frame", () => {
        const { model, canvasHost, canvas, painter } = setup();
        model.run("viewport.zoom", {
            axisId: "x",
            factor: 0.5,
            around: 500_000,
        });
        model.run("viewport.pan", { axisId: "x", by: 1000 });
        expect(canvasHost.reads()).toBe(1);
        canvas.clear();
        canvasHost.changeTheme({ "--chart-series-a-color": "orange" });
        expect(canvas.named("stroke")).toHaveLength(0);
        canvasHost.frame();
        expect(canvasHost.reads()).toBe(2);
        expect(canvas.named("stroke")[0]?.strokeStyle).toBe("orange");
        expect(painter.get("tokens").series.a?.color).toBe("orange");
    });

    it("resizes the backing store when the pixel ratio changes", () => {
        const { canvasHost, canvas, fake } = setup();
        canvasHost.setRatio(2);
        canvasHost.frame();
        expect(canvas.canvas.width).toBe(2000);
        expect(canvas.canvas.height).toBe(800);
        expect(canvas.named("setTransform").at(-1)?.args).toEqual([
            2, 0, 0, 2, 0, 0,
        ]);
        fake.resize({ width: 500.5, height: 300 });
        expect(canvas.canvas.width).toBe(1001);
    });

    it("dims the series with no selected point while a selection exists", () => {
        const { model, canvas, canvasHost } = setup();
        canvasHost.changeTheme({ "--chart-unselected-opacity": "0.25" });
        canvasHost.frame();
        canvas.clear();
        model.run("selection.set", { points: [{ seriesId: "b", index: 3 }] });
        const strokes = canvas.named("stroke");
        expect(strokes.map((call) => call.globalAlpha)).toEqual([
            0.25, 1, 0.25,
        ]);
    });

    it("draws scatter points as one path, squares or circles by token, and bars as rects", () => {
        const data = createChartData();
        const model = createChartModel(
            {
                version: 1,
                axes: [
                    { id: "x", dimension: "x", scale: "linear" },
                    { id: "y", dimension: "y", scale: "linear" },
                    {
                        id: "band",
                        dimension: "x",
                        scale: "band",
                        categories: ["p", "q"],
                    },
                ],
                series: [
                    { id: "s", kind: "scatter", xAxisId: "x", yAxisId: "y" },
                    { id: "t", kind: "scatter", xAxisId: "x", yAxisId: "y" },
                    { id: "bars", kind: "bar", xAxisId: "band", yAxisId: "y" },
                ],
            },
            { extentOf: dataExtentOf(data) },
        );
        data.set(
            "s",
            { x: new Float64Array([3, 1, 2]), y: new Float64Array([1, 2, 3]) },
            { sorted: false },
        );
        data.set(
            "t",
            { x: new Float64Array([1, 2]), y: new Float64Array([2, 1]) },
            { sorted: false },
        );
        data.set("bars", {
            x: new Float64Array([0, 1]),
            y: new Float64Array([2, 3]),
        });
        const fake = createFakeHost();
        const engine = createChartEngine({ model, data, host: fake.host });
        engine.adapter.attach(fakeElement());
        const canvasHost = fakeCanvasHost({
            "--chart-point-size": "4",
            "--chart-series-t-point-shape": "circle",
        });
        const canvas = fakeCanvas();
        createCanvasPainter({
            engine,
            model,
            canvas: canvas.canvas,
            host: canvasHost.host,
        });
        // three squares (the clip rect is the first rect), two circles, two bars
        expect(canvas.named("rect")).toHaveLength(1 + 3);
        expect(canvas.named("rect")[1]?.args.slice(2)).toEqual([4, 4]);
        expect(canvas.named("arc")).toHaveLength(2);
        expect(canvas.named("fill")).toHaveLength(2);
        expect(canvas.named("fillRect")).toHaveLength(2);
    });

    it("token mode writes scatter points as pixels under the paths, circles stamped from a mask", () => {
        const data = createChartData();
        const model = createChartModel(
            {
                version: 1,
                axes: [
                    { id: "x", dimension: "x", scale: "linear" },
                    { id: "y", dimension: "y", scale: "linear" },
                ],
                series: [
                    { id: "s", kind: "scatter", xAxisId: "x", yAxisId: "y" },
                    { id: "c", kind: "scatter", xAxisId: "x", yAxisId: "y" },
                ],
            },
            { extentOf: dataExtentOf(data) },
        );
        for (const id of ["s", "c"]) {
            data.set(
                id,
                {
                    x: new Float64Array([0, 5, 10]),
                    y: new Float64Array([0, 5, 10]),
                },
                { sorted: false },
            );
        }
        const fake = createFakeHost();
        const engine = createChartEngine({ model, data, host: fake.host });
        engine.adapter.setLayout({ insets: INSETS });
        engine.adapter.attach(fakeElement());
        const canvasHost = fakeCanvasHost({
            "--chart-color": "#ff0000",
            "--chart-series-c-point-shape": "circle",
        });
        canvasHost.setRatio(2);
        const canvas = fakeCanvas({ pixels: true });
        const painter = createCanvasPainter({
            engine,
            model,
            canvas: canvas.canvas,
            host: canvasHost.host,
        });
        // the plot's region in device pixels: (50, 10) 940 × 360 at ratio 2
        expect(canvas.named("createImageData")[0]?.args).toEqual([1880, 720]);
        const put = canvas.named("putImageData")[0];
        expect(put?.args.slice(1)).toEqual([100, 20]);
        const image = put?.args[0] as { data: Uint8ClampedArray };
        const painted = image.data.filter(
            (_, i) => i % 4 === 3 && image.data[i] === 255,
        );
        // three 2 px squares at ratio 2: 4 × 4 device pixels each, clipped at the plot's corners
        expect(painted.length).toBeGreaterThan(16);
        expect(painter.get("paint-stats").rasterPoints).toBe(6);
        // no path per point, round ones included
        expect(canvas.named("arc")).toHaveLength(0);
        expect(canvas.named("rect")).toHaveLength(1);
        // paint function mode draws every series itself
        canvas.clear();
        const seen: string[] = [];
        painter.run("set-paint", {
            paint: (_context, mark) => {
                seen.push(mark.seriesId);
            },
        });
        expect(seen).toEqual(["s", "c"]);
        expect(canvas.named("putImageData")).toHaveLength(0);
        painter.run("set-paint", {});
        expect(canvas.named("putImageData")).toHaveLength(1);
    });

    it("ends a line at a gap", () => {
        const data = createChartData();
        const model = createChartModel(
            {
                version: 1,
                axes: [
                    { id: "x", dimension: "x", scale: "linear" },
                    { id: "y", dimension: "y", scale: "linear" },
                ],
                series: [{ id: "a", kind: "line", xAxisId: "x", yAxisId: "y" }],
            },
            { extentOf: dataExtentOf(data) },
        );
        data.set("a", {
            x: new Float64Array([0, 1, 2, 3, 4]),
            y: new Float64Array([1, 2, Number.NaN, 3, 4]),
        });
        const fake = createFakeHost();
        const engine = createChartEngine({ model, data, host: fake.host });
        engine.adapter.attach(fakeElement());
        const canvas = fakeCanvas();
        createCanvasPainter({
            engine,
            model,
            canvas: canvas.canvas,
            host: fakeCanvasHost().host,
        });
        expect(canvas.named("moveTo")).toHaveLength(2);
        expect(canvas.named("lineTo")).toHaveLength(2);
    });

    it("repaints on request, and stops listening when destroyed", () => {
        const { model, painter, canvasHost } = setup();
        expect(painter.run("repaint").ok).toBe(true);
        expect(painter.get("paint-stats").paints).toBe(2);
        expect(painter.run("refresh-tokens").ok).toBe(true);
        expect(canvasHost.reads()).toBe(2);
        expect(painter.run("nothing" as "repaint").ok).toBe(false);
        painter.destroy();
        expect(canvasHost.listeners()).toBe(0);
        model.run("viewport.zoom", {
            axisId: "x",
            factor: 0.5,
            around: 500_000,
        });
        expect(painter.get("paint-stats").paints).toBe(3);
    });
});
