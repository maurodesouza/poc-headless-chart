import { describe, expect, it } from "vitest";
import { createChartEngine } from "../../src/engine/chart-engine.ts";
import { isBufferView } from "../../src/marks/create-buffer-view.ts";
import { createFixture } from "../fixtures/chart.ts";
import { createFakeHost, fakeElement, input } from "../fixtures/fake-host.ts";
import { drag, shapesChart, wheel } from "../fixtures/shapes-chart.ts";

const INSETS = { top: 10, bottom: 30, start: 50, end: 10 };

describe("the render pipeline: a viewport step runs no layout", () => {
    it("the cartesian series keep their buffers through a wheel zoom and a drag pan", () => {
        const { model, data } = createFixture();
        const fake = createFakeHost();
        const engine = createChartEngine({ model, data, host: fake.host });
        engine.adapter.setLayout({ insets: INSETS });
        const element = fakeElement();
        engine.adapter.attach(element);
        const before = engine.get("view");
        const runs = engine.get("view-stats").layoutRuns;
        expect(runs).toBe(3);
        expect(before.series[0]?.buffers.runs[0]?.kind).toBe("polyline");
        wheel(engine, element, fake);
        drag(element, fake);
        const after = engine.get("view");
        expect(after.axisBy.x?.domain).not.toEqual(before.axisBy.x?.domain);
        expect(engine.get("view-stats").layoutRuns).toBe(runs);
        after.series.forEach((series, i) => {
            expect(series.buffers).toBe(before.series[i]?.buffers);
            expect(series.transform).not.toBe(before.series[i]?.transform);
        });
        // the buffers are the data store's own arrays, drawn through the axes
        const a = after.series[0];
        const run = a?.buffers.runs[0];
        expect(run?.kind === "polyline" && run.xs).toBe(data.get("a")?.x);
        const xScale = after.axisBy.x?.scale;
        if (!xScale || xScale.kind === "band") throw new Error("no x scale");
        expect(a?.transform.x.map(500_000)).toBeCloseTo(xScale.map(500_000));
    });

    it("a buffer layout runs once, and its view follows the viewport by transform", () => {
        const { engine, fake, element, calls } = shapesChart();
        const first = engine.get("view").layout;
        if (!first || !isBufferView(first))
            throw new Error("not a buffer view");
        expect(calls.buffers).toBe(1);
        const runs = engine.get("view-stats").layoutRuns;
        wheel(engine, element, fake);
        drag(element, fake);
        const last = engine.get("view").layout;
        if (!last || !isBufferView(last)) throw new Error("not a buffer view");
        expect(calls.buffers).toBe(1);
        expect(engine.get("view-stats").layoutRuns).toBe(runs);
        expect(last).not.toBe(first);
        expect(last.buffers).toBe(first.buffers);
        expect(last.index).toBe(first.index);
        expect(last.transform.x.k).toBeGreaterThan(first.transform.x.k);
        // a resize is a new layout
        fake.resize({ width: 800, height: 300 });
        engine.get("view");
        expect(calls.buffers).toBe(2);
    });

    it("makes only the hovered and focused marks as objects", () => {
        const { engine, model, element, fake } = shapesChart();
        const view = engine.get("view").layout;
        if (!view || !isBufferView(view)) throw new Error("not a buffer view");
        const rect = view.markOf({ seriesId: "s", index: 1 });
        if (rect?.shape.type !== "rect") throw new Error("no rect");
        const made = view.materialized();
        element.dispatchEvent(
            input("pointermove", {
                clientX: rect.shape.x + rect.shape.width / 3,
                clientY: rect.shape.y + rect.shape.height / 3,
            }),
        );
        fake.frame();
        expect(engine.get("hover")?.target).toMatchObject({
            seriesId: "s",
            index: 1,
        });
        element.dispatchEvent(new Event("focus"));
        expect(model.run("point.focus", { seriesId: "s", index: 6 }).ok).toBe(
            true,
        );
        fake.frame();
        const used = view.materialized() - made;
        expect(used).toBeGreaterThan(0);
        expect(used).toBeLessThanOrEqual(4);
        expect(used).toBeLessThan(view.buffers.count);
        // all of them only when asked
        expect(view.marks).toHaveLength(view.buffers.count);
        expect(view.materialized() - made - used).toBe(view.buffers.count);
    });
});
