import { describe, expect, it } from "vitest";
import { createMarksPainter } from "../../src/canvas/create-marks-painter.ts";
import { traceMark } from "../../src/canvas/trace-mark.ts";
import { createChartData } from "../../src/data/create-chart-data.ts";
import { createChartEngine } from "../../src/engine/chart-engine.ts";
import { createChartModel } from "../../src/model/create-chart-model.ts";
import { createPolarLayout } from "../../src/polar/create-polar-layout.ts";
import {
    fakeCanvas,
    fakeCanvasHost,
    fakeContext,
} from "../fixtures/fake-canvas.ts";
import { createFakeHost, fakeElement } from "../fixtures/fake-host.ts";

function pie() {
    const data = createChartData();
    data.set("share", {
        x: Float64Array.of(0, 1, 2),
        y: Float64Array.of(1, 1, 2),
    });
    const layout = createPolarLayout();
    const model = createChartModel(
        { version: 1, axes: [], series: [{ id: "share", kind: "pie" }] },
        { commands: layout.commands },
    );
    const engine = createChartEngine({
        model,
        data,
        host: createFakeHost().host,
        layout,
    });
    engine.adapter.attach(fakeElement());
    return { engine, model, data };
}

describe("the marks painter", () => {
    it("draws a layout's marks in batches of one look, at the pixel ratio", () => {
        const { engine, data } = pie();
        const canvas = fakeCanvas();
        const canvasHost = fakeCanvasHost();
        const big = { fill: "red" };
        const small = { fill: "blue", stroke: "white", lineWidth: 2 };
        const painter = createMarksPainter({
            engine,
            canvas: canvas.canvas,
            host: canvasHost.host,
            style: (mark) => (mark.value > 1 ? big : small),
        });
        expect([canvas.canvas.width, canvas.canvas.height]).toEqual([
            1000, 400,
        ]);
        // slices 0 and 1 share a look: one path; slice 2 another
        expect(painter.stats()).toMatchObject({
            paints: 1,
            marks: 3,
            batches: 2,
        });
        const fills = canvas.named("fill");
        expect(fills.map((call) => call.fillStyle)).toEqual(["blue", "red"]);
        expect(canvas.named("stroke")).toHaveLength(1);
        expect(canvas.named("arc")).toHaveLength(3);
        // a data change repaints; a hover does not
        canvas.clear();
        data.set("share", {
            x: Float64Array.of(0, 1),
            y: Float64Array.of(1, 3),
        });
        expect(painter.stats().paints).toBe(2);
        painter.destroy();
        data.set("share", { x: Float64Array.of(0), y: Float64Array.of(1) });
        expect(painter.stats().paints).toBe(2);
    });

    it("skips the marks the style returns null for", () => {
        const { engine } = pie();
        const canvas = fakeCanvas();
        const painter = createMarksPainter({
            engine,
            canvas: canvas.canvas,
            host: fakeCanvasHost().host,
            style: (mark) => (mark.index === 0 ? { fill: "red" } : null),
        });
        expect(painter.stats().batches).toBe(1);
        expect(canvas.named("arc")).toHaveLength(1);
    });

    it("traces every shape type", () => {
        const recorder = fakeContext();
        traceMark(recorder.context, {
            type: "rect",
            x: 0,
            y: 0,
            width: 2,
            height: 3,
        });
        traceMark(recorder.context, { type: "circle", cx: 0, cy: 0, r: 2 });
        traceMark(recorder.context, {
            type: "polygon",
            rings: [Float64Array.of(0, 0, 1, 0, 1, 1)],
        });
        traceMark(recorder.context, {
            type: "polyline",
            points: Float64Array.of(0, 0, 4, 4),
            width: 1,
        });
        traceMark(recorder.context, {
            type: "ribbon",
            x0: 0,
            y0: 10,
            x1: 50,
            y1: 30,
            thickness: 4,
        });
        traceMark(recorder.context, {
            type: "candle",
            x: 0,
            width: 6,
            open: 10,
            high: 2,
            low: 20,
            close: 5,
            style: "candle",
        });
        traceMark(recorder.context, {
            type: "box",
            x: 0,
            width: 8,
            min: 30,
            q1: 20,
            median: 15,
            q3: 10,
            max: 0,
        });
        expect(recorder.named("rect")).toHaveLength(3);
        expect(recorder.named("bezierCurveTo")).toHaveLength(2);
        // the ribbon's top edge starts half its thickness above its source centre
        expect(
            recorder.named("moveTo").find((call) => call.args[1] === 8)?.args,
        ).toEqual([0, 8]);
        // an empty rect and a zero-radius circle draw nothing
        recorder.clear();
        traceMark(recorder.context, {
            type: "rect",
            x: 0,
            y: 0,
            width: 0,
            height: 3,
        });
        traceMark(recorder.context, { type: "circle", cx: 0, cy: 0, r: 0 });
        expect(recorder.calls).toEqual([]);
    });
});
