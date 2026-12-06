import { describe, expect, it } from "vitest";
import { createChartData } from "../../src/data/create-chart-data.ts";
import { dataExtentOf } from "../../src/data/data-extent-of.ts";
import { createChartEngine } from "../../src/engine/chart-engine.ts";
import { createChartModel } from "../../src/model/create-chart-model.ts";
import { createWebglPainter } from "../../src/webgl/create-webgl-painter.ts";
import { encodeValues, splitValue } from "../../src/webgl/webgl-programs.ts";
import { fakeGl, fakeWebglCanvas, fakeWebglHost } from "../fixtures/fake-gl.ts";
import { createFakeHost, fakeElement } from "../fixtures/fake-host.ts";

const T0 = Date.UTC(2025, 0, 1);

/** A time-axis line `l` (1000 points a minute apart) and a scatter `s` (500 points). */
function setup(options: { webgl?: boolean } = {}) {
    const data = createChartData();
    const model = createChartModel(
        {
            version: 1,
            axes: [
                { id: "x", dimension: "x", scale: "time" },
                { id: "y", dimension: "y", scale: "linear" },
            ],
            series: [
                { id: "l", kind: "line", xAxisId: "x", yAxisId: "y" },
                { id: "s", kind: "scatter", xAxisId: "x", yAxisId: "y" },
            ],
        },
        { extentOf: dataExtentOf(data) },
    );
    const x = new Float64Array(1000).map((_, i) => T0 + i * 60_000);
    data.set("l", { x, y: new Float64Array(1000).map((_, i) => Math.sin(i)) });
    data.set(
        "s",
        {
            x: x.slice(0, 500),
            y: new Float64Array(500).map((_, i) => Math.cos(i)),
        },
        { sorted: false },
    );
    const fake = createFakeHost();
    const engine = createChartEngine({ model, data, host: fake.host });
    engine.adapter.setLayout({
        insets: { top: 10, bottom: 30, start: 50, end: 10 },
    });
    engine.adapter.attach(fakeElement());
    const gl = fakeGl();
    const host = fakeWebglHost(
        {
            "--chart-series-l-color": "red",
            "--chart-series-s-color": "blue",
            "--chart-line-width": "2",
            "--chart-point-size": "3",
            "--chart-unselected-opacity": "0.25",
        },
        options.webgl === false ? null : gl.gl,
    );
    const canvas = fakeWebglCanvas();
    const painter = createWebglPainter({
        engine,
        model,
        data,
        canvas,
        host: host.host,
    });
    return { data, model, engine, gl, host, canvas, painter };
}

describe("the WebGL painter", () => {
    it("uploads each series once and draws points and line segments", () => {
        const { gl, canvas, painter } = setup();
        expect(canvas.width).toBe(1000);
        expect(canvas.height).toBe(400);
        expect(gl.named("bufferData")).toHaveLength(2);
        expect(painter.get("paint-stats").uploads).toBe(2);
        // the line: one quad per segment; the scatter: one point each
        expect(gl.named("drawArraysInstanced")[0]?.args.slice(1)).toEqual([
            0, 4, 999,
        ]);
        expect(gl.named("drawArrays")[0]?.args.slice(1)).toEqual([0, 500]);
        // clipped to the plot (device pixels from the bottom)
        expect(gl.named("scissor")[0]?.args).toEqual([50, 30, 940, 360]);
        expect(gl.uniform("u_halfWidth")).toEqual([1]);
        expect(gl.uniform("u_size")).toEqual([3]);
        expect(gl.uniform("u_color")).toEqual([0, 0, 1, 1]);
    });

    it("zooms by uniforms only: no upload, the axis' line in the uniforms", () => {
        const { gl, model, engine, painter } = setup();
        gl.clear();
        model.run(
            "viewport.zoom",
            { axisId: "x", domain: [T0 + 100 * 60_000, T0 + 200 * 60_000] },
            { transient: true },
        );
        expect(gl.named("bufferData")).toHaveLength(0);
        expect(painter.get("paint-stats").paints).toBe(2);
        const axis = engine.get("view").axisBy.x;
        if (!axis || axis.scale.kind === "band") throw new Error("no x axis");
        const scale = gl.uniform("u_scale") as number[];
        expect(scale[0]).toBeCloseTo(940 / (100 * 60_000), 12);
        // the domain's start less the series' origin (its first x), split in two floats
        const [hi, lo] = gl.uniform("u_startHi") as number[];
        const [loX] = gl.uniform("u_startLo") as number[];
        expect((hi as number) + (loX as number)).toBe(100 * 60_000);
        expect(lo).toBeDefined();
        expect((gl.uniform("u_offset") as number[])[0]).toBeCloseTo(50, 9);
    });

    it("uploads again only the series whose data was replaced", () => {
        const { gl, data } = setup();
        gl.clear();
        data.set("l", {
            x: new Float64Array([T0, T0 + 1]),
            y: new Float64Array([1, 2]),
        });
        expect(gl.named("bufferData")).toHaveLength(1);
        expect(gl.named("deleteBuffer")).toHaveLength(1);
    });

    it("uploads again a series set again over the same arrays (changed in place)", () => {
        const { gl, data } = setup();
        const stored = data.get("l");
        if (!stored) throw new Error("no series");
        gl.clear();
        stored.y[0] = 5;
        data.set("l", { x: stored.x, y: stored.y });
        expect(gl.named("bufferData")).toHaveLength(1);
    });

    it("releases its buffers, programs and shaders on destroy", () => {
        const { gl, painter } = setup();
        // the shaders go with their program once linked
        expect(gl.named("deleteShader")).toHaveLength(4);
        gl.clear();
        painter.destroy();
        expect(gl.named("deleteBuffer")).toHaveLength(2);
        expect(gl.named("deleteVertexArray")).toHaveLength(1);
        expect(gl.named("deleteProgram")).toHaveLength(2);
    });

    it("repaints from the tokens after a theme switch, on the next frame", () => {
        const { gl, host, painter } = setup();
        gl.clear();
        host.changeTheme({ "--chart-series-s-color": "green" });
        expect(gl.named("drawArrays")).toHaveLength(0);
        host.frame();
        expect(painter.get("paint-stats").tokenReads).toBe(2);
        expect(gl.uniform("u_color")).toEqual([0, 128 / 255, 0, 1]);
    });

    it("restores a lost context: new programs, values uploaded again, repainted", () => {
        const { gl, host, painter } = setup();
        host.loseContext();
        gl.clear();
        host.restoreContext();
        expect(painter.get("paint-stats").contextLosses).toBe(1);
        expect(gl.named("linkProgram")).toHaveLength(2);
        expect(gl.named("bufferData")).toHaveLength(2);
        expect(gl.named("drawArrays")).toHaveLength(1);
    });

    it("fades the series with no selected point, and draws nothing without WebGL2", () => {
        const { gl, model } = setup();
        gl.clear();
        model.run("selection.set", { points: [{ seriesId: "l", index: 3 }] });
        expect(gl.uniform("u_color")).toEqual([0, 0, 1, 0.25]);
        const none = setup({ webgl: false });
        expect(none.painter.get("paint-stats").supported).toBe(false);
        expect(none.painter.get("paint-stats").paints).toBe(0);
    });
});

describe("encodeValues", () => {
    it("keeps a time axis' float64 precision in two float32 parts", () => {
        const x = new Float64Array([T0 + 123_456_789.25, T0 + 60_000]);
        const y = new Float64Array([1e-3, Number.NaN]);
        const out = encodeValues(x, y, 2, T0, 0);
        expect((out[0] as number) + (out[2] as number)).toBe(123_456_789.25);
        expect((out[4] as number) + (out[6] as number)).toBe(60_000);
        expect(Number.isNaN(out[5] as number)).toBe(true);
        const [hi, lo] = splitValue(123_456_789.25);
        expect(hi + lo).toBe(123_456_789.25);
    });
});
