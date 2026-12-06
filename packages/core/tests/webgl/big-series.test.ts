// Epic E (#27, #28): the WebGL painter at volume. A big series is uploaded in chunks, so its first
// frame draws at once; and a zoom or pan step does no per-point work on the CPU at all.
import { describe, expect, it } from "vitest";
import { createChartData } from "../../src/data/create-chart-data.ts";
import { dataExtentOf } from "../../src/data/data-extent-of.ts";
import { createChartEngine } from "../../src/engine/chart-engine.ts";
import { createChartModel } from "../../src/model/create-chart-model.ts";
import { createWebglPainter } from "../../src/webgl/create-webgl-painter.ts";
import { fakeGl, fakeWebglCanvas, fakeWebglHost } from "../fixtures/fake-gl.ts";
import { createFakeHost, fakeElement, input } from "../fixtures/fake-host.ts";

/** A seeded generator, so a failure replays. */
function seeded(seed: number) {
    let state = seed;
    return () => {
        state = (state * 16807) % 2147483647;
        return state / 2147483647;
    };
}

/** A Float64Array whose element reads are counted (per-point work reads the values). */
function counted(values: Float64Array, reads: { count: number }): Float64Array {
    return new Proxy(values, {
        get(target, key) {
            if (typeof key === "string" && /^\d+$/.test(key)) reads.count++;
            const value = Reflect.get(target, key, target);
            return typeof value === "function" ? value.bind(target) : value;
        },
    });
}

function setup(points: number, reads?: { count: number }) {
    const next = seeded(9);
    const data = createChartData();
    const model = createChartModel(
        {
            version: 1,
            axes: [
                { id: "x", dimension: "x", scale: "linear" },
                { id: "y", dimension: "y", scale: "linear" },
            ],
            series: [{ id: "s", kind: "scatter", xAxisId: "x", yAxisId: "y" }],
        },
        { extentOf: dataExtentOf(data) },
    );
    const x = new Float64Array(points).map(() => next() * 100);
    const y = new Float64Array(points).map(() => next() * 100);
    data.set(
        "s",
        reads ? { x: counted(x, reads), y: counted(y, reads) } : { x, y },
        { sorted: false },
    );
    const fake = createFakeHost();
    const engine = createChartEngine({ model, data, host: fake.host });
    const element = fakeElement();
    engine.adapter.attach(element);
    const gl = fakeGl();
    const host = fakeWebglHost(
        {
            "--chart-series-s-color": "blue",
            "--chart-point-size": "2",
        },
        gl.gl,
    );
    const painter = createWebglPainter({
        engine,
        model,
        data,
        canvas: fakeWebglCanvas(),
        host: host.host,
    });
    return { engine, model, gl, host, painter, fake, element };
}

describe("the WebGL painter at volume", () => {
    it("draws a big series' first chunk in the first frame, and the rest on the next frames", () => {
        const points = 700_000;
        const { gl, host, painter } = setup(points);
        // one buffer of the whole size, its first chunk written: the first frame has points
        expect(gl.named("bufferData")).toHaveLength(1);
        expect(gl.named("bufferData")[0]?.args[1]).toBe(points * 16);
        expect(gl.named("bufferSubData")).toHaveLength(1);
        const first = painter.get("paint-stats");
        expect(first.points).toBeGreaterThan(0);
        expect(first.points).toBeLessThan(points);
        expect(first.pending).toBe(true);
        expect(gl.named("drawArrays").at(-1)?.args.slice(1)).toEqual([
            0,
            first.points,
        ]);
        // the next frames upload the rest (here at once: the fake clock does not move) and draw it
        host.frame();
        const done = painter.get("paint-stats");
        expect(done.pending).toBe(false);
        expect(done.points).toBe(points);
        expect(gl.named("drawArrays").at(-1)?.args.slice(1)).toEqual([
            0,
            points,
        ]);
        // chunks are contiguous and cover the series once
        const offsets = gl
            .named("bufferSubData")
            .map((call) => call.args[1] as number);
        expect(offsets[0]).toBe(0);
        expect(new Set(offsets).size).toBe(offsets.length);
    });

    it("a zoom or pan step reads no point on the CPU: no geometry, no hit test, no upload", () => {
        const reads = { count: 0 };
        const { engine, gl, fake, element, painter } = setup(50_000, reads);
        // the pointer rests on the plot (its hover queried the points once)
        element.dispatchEvent(
            input("pointermove", { clientX: 500, clientY: 200 }),
        );
        fake.frame();
        expect(engine.get("hover")?.target).not.toBeNull();
        const paints = painter.get("paint-stats").paints;
        reads.count = 0;
        gl.clear();
        // a wheel zoom, step by step
        for (let step = 0; step < 10; step++) {
            element.dispatchEvent(
                input("wheel", { clientX: 500, clientY: 200, deltaY: -20 }),
            );
            fake.frame();
        }
        // a drag pan
        element.dispatchEvent(
            input("pointerdown", { clientX: 500, clientY: 200 }),
        );
        for (let step = 1; step <= 10; step++) {
            element.dispatchEvent(
                input("pointermove", {
                    clientX: 500 + step * 10,
                    clientY: 200,
                }),
            );
            fake.frame();
        }
        expect(engine.is("panning")).toBe(true);
        expect(painter.get("paint-stats").paints).toBeGreaterThan(paints + 15);
        expect(reads.count).toBe(0);
        expect(gl.named("bufferData")).toHaveLength(0);
        expect(gl.named("bufferSubData")).toHaveLength(0);
    });
});
