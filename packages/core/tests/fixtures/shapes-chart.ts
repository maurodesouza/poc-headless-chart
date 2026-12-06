// A chart whose layout is on the render pipeline: one mark of every shape kind in data space
// (0..600 × 0..340) on two linear axes, so the engine's wheel zoom and drag pan are transform
// steps over the same buffers.

import { expect } from "vitest";
import { cartesianTransform } from "../../src/coord/cartesian-transform.ts";
import { createChartData } from "../../src/data/create-chart-data.ts";
import { createChartEngine } from "../../src/engine/chart-engine.ts";
import type { ChartLayout } from "../../src/marks/chart-layout.ts";
import { marksToBuffers } from "../../src/marks/create-mark-buffers-builder.ts";
import { createChartModel } from "../../src/model/create-chart-model.ts";
import { createFakeHost, fakeElement, input } from "./fake-host.ts";
import { everyShapeMarks } from "./family-views.ts";

const INSETS = { top: 10, bottom: 30, start: 50, end: 10 };

/** A layout of one mark of every shape kind, in data space (0..600 × 0..340), on two axes. */
export function shapesLayout(
    calls: { buffers: number },
    yFrom = 0,
): ChartLayout {
    return {
        family: "test",
        buffers: ({ plot }) => {
            calls.buffers += 1;
            return {
                buffers: marksToBuffers(everyShapeMarks()),
                frame: { ...plot, cx: 0, cy: 0, radius: 0, innerRadius: 0 },
            };
        },
        transform: ({ axisBy }) => cartesianTransform(axisBy, "x", "y"),
        extent: (axisId) => (axisId === "x" ? [0, 600] : [yFrom, 340]),
    };
}

/** The chart; `yScale: "log"` makes the y axis curved (from 1). */
export function shapesChart(options: { yScale?: "linear" | "log" } = {}) {
    const yScale = options.yScale ?? "linear";
    const calls = { buffers: 0 };
    const layout = shapesLayout(calls, yScale === "log" ? 1 : 0);
    const data = createChartData();
    data.set("s", { x: Float64Array.of(0), y: Float64Array.of(0) });
    const model = createChartModel(
        {
            version: 1,
            axes: [
                { id: "x", dimension: "x", scale: "linear" },
                { id: "y", dimension: "y", scale: yScale },
            ],
            series: [{ id: "s", kind: "box", xAxisId: "x", yAxisId: "y" }],
        },
        { extentOf: (axisId, state) => layout.extent?.(axisId, state, data) },
    );
    const fake = createFakeHost();
    const engine = createChartEngine({ model, data, host: fake.host, layout });
    engine.adapter.setLayout({ insets: INSETS });
    const element = fakeElement();
    engine.adapter.attach(element);
    return { engine, model, fake, element, calls };
}

/** A wheel zoom of 400 ms at the plot's middle, then its rest. */
export function wheel(
    engine: { is(name: "zooming"): boolean },
    element: EventTarget,
    fake: ReturnType<typeof createFakeHost>,
) {
    for (let t = 0; t < 400; t += 50) {
        element.dispatchEvent(
            input("wheel", { deltaY: -40, clientX: 500, clientY: 200 }),
        );
        fake.frame();
        fake.advance(50);
    }
    expect(engine.is("zooming")).toBe(true);
    fake.advance(300);
}

/** A drag pan of 200 px. */
export function drag(
    element: EventTarget,
    fake: ReturnType<typeof createFakeHost>,
) {
    element.dispatchEvent(input("pointerdown", { clientX: 400, clientY: 200 }));
    for (let x = 400; x < 600; x += 20) {
        element.dispatchEvent(
            input("pointermove", { clientX: x, clientY: 210, buttons: 1 }),
        );
        fake.frame();
    }
    element.dispatchEvent(input("pointerup", { clientX: 600, clientY: 210 }));
    fake.frame();
}
