import { describe, expect, it } from "vitest";
import { createChartData } from "../../src/data/create-chart-data.ts";
import { createChartEngine } from "../../src/engine/chart-engine.ts";
import type { ChartDocument } from "../../src/model/chart-types.ts";
import { createChartModel } from "../../src/model/create-chart-model.ts";
import { createPolarLayout } from "../../src/polar/create-polar-layout.ts";
import { POLAR_COMMANDS } from "../../src/polar.ts";
import { createFakeHost, fakeElement, input } from "../fixtures/fake-host.ts";

const values = (...list: number[]) => ({
    x: Float64Array.from(list, (_, index) => index),
    y: Float64Array.from(list),
});

function chart(
    document: ChartDocument,
    series: Record<string, number[]>,
    options: Parameters<typeof createPolarLayout>[0] = {},
) {
    const data = createChartData();
    for (const [id, list] of Object.entries(series))
        data.set(id, values(...list));
    const layout = createPolarLayout(options);
    const model = createChartModel(document, { commands: layout.commands });
    const fake = createFakeHost();
    const engine = createChartEngine({ model, data, host: fake.host, layout });
    const element = fakeElement();
    const detach = engine.adapter.attach(element);
    return { data, model, engine, element, fake, detach };
}

const PIE: ChartDocument = {
    version: 1,
    axes: [],
    series: [{ id: "share", kind: "pie" }],
};

describe("pie and donut", () => {
    it("splits the full turn by value, slices in data order", () => {
        const { engine } = chart(PIE, { share: [1, 1, 2] });
        const layout = engine.get("view").layout;
        const arcs = layout?.marks.map((mark) =>
            mark.shape.type === "arc"
                ? [mark.shape.startAngle, mark.shape.endAngle]
                : [],
        );
        expect(arcs?.[0]?.[0]).toBeCloseTo(0);
        expect(arcs?.[0]?.[1]).toBeCloseTo(Math.PI / 2);
        expect(arcs?.[2]?.[1]).toBeCloseTo(Math.PI * 2);
        expect(layout?.marks[2]?.fields?.share).toBeCloseTo(0.5);
        // the plot is 1000 × 400: the radius is 200 less the margin, centred
        expect(layout?.frame).toMatchObject({ cx: 500, cy: 200, radius: 192 });
    });

    it("leaves a hole for a donut and skips zero, negative and missing values", () => {
        const { engine } = chart(
            PIE,
            { share: [3, 0, -1, Number.NaN, 1] },
            {
                innerRadius: 0.5,
            },
        );
        const marks = engine.get("view").layout?.marks ?? [];
        expect(marks.map((mark) => mark.index)).toEqual([0, 4]);
        expect(marks[0]?.shape).toMatchObject({
            innerRadius: 96,
            outerRadius: 192,
        });
    });

    it("nests several pies as rings, the first innermost", () => {
        const { engine } = chart(
            {
                version: 1,
                axes: [],
                series: [
                    { id: "inner", kind: "pie" },
                    { id: "outer", kind: "pie" },
                ],
            },
            { inner: [1, 1], outer: [1, 2, 3] },
        );
        const marks = engine.get("view").layout?.marks ?? [];
        expect(
            marks.filter((m) => m.seriesId === "outer")[0]?.shape,
        ).toMatchObject({
            innerRadius: 96,
            outerRadius: 192,
        });
    });

    it("hovers and selects a slice by pointer through the sector hit test", () => {
        const { engine, element, fake, model } = chart(PIE, {
            share: [1, 1, 2],
        });
        // 3 o'clock, inside the radius: the second slice (a quarter to a half turn)
        element.dispatchEvent(
            input("pointermove", { clientX: 600, clientY: 210 }),
        );
        fake.frame();
        expect(engine.get("hover")?.target).toMatchObject({
            seriesId: "share",
            index: 1,
        });
        element.dispatchEvent(
            input("pointerdown", { clientX: 600, clientY: 210 }),
        );
        element.dispatchEvent(
            input("pointerup", { clientX: 600, clientY: 210 }),
        );
        expect(model.get("selection")).toEqual([
            { seriesId: "share", index: 1 },
        ]);
        // outside the pie: nothing
        element.dispatchEvent(
            input("pointermove", { clientX: 900, clientY: 200 }),
        );
        fake.frame();
        expect(engine.get("hover")?.target).toBeNull();
    });

    it("walks the slices by keyboard and announces their share", () => {
        const { engine } = chart(PIE, { share: [1, 3] });
        expect(
            engine.get("keymap").some((entry) => entry.action === "zoom-in"),
        ).toBe(false);
        engine.run("key", { key: "ArrowRight" });
        engine.run("key", { key: "ArrowRight" });
        expect(engine.get("focused-point")).toMatchObject({
            seriesId: "share",
            index: 1,
            y: 3,
        });
        expect(engine.get("announcement")).toMatchObject({
            kind: "focus",
            index: 1,
            y: 3,
            position: 2,
            count: 2,
            fields: { share: 0.75 },
        });
        engine.run("key", { key: "ArrowRight" });
        expect(engine.get("focused-point")?.index).toBe(1);
    });

    it("explodes a slice through untrusted JSON, moving it out along its middle", () => {
        const { engine, model } = chart(PIE, { share: [1, 1, 2] });
        const before = engine.get("view").layout?.marks[1]?.shape;
        const result = model.dispatch({
            command: "slice.explode",
            payload: { seriesId: "share", index: 1 },
        });
        expect(result.ok).toBe(true);
        expect(
            model.is("slice-exploded", { seriesId: "share", index: 1 }),
        ).toBe(true);
        const after = engine.get("view").layout?.marks[1]?.shape;
        // the second slice spans 3 to 6 o'clock: it moves 10 px down and right
        if (after?.type !== "arc" || before?.type !== "arc") throw new Error();
        expect(after.cx - before.cx).toBeCloseTo(10 * Math.SQRT1_2);
        expect(after.cy - before.cy).toBeCloseTo(10 * Math.SQRT1_2);
        expect(
            model.dispatch({
                command: "slice.explode",
                payload: { seriesId: "share" },
            }).ok,
        ).toBe(false);
        expect(
            model.run("slice.explode", { seriesId: "share", index: 1 }).ok,
        ).toBe(true);
        expect(model.get("exploded")).toEqual([]);
    });

    it("refuses to explode a radar point, and is unknown without the polar commands", () => {
        const { model } = chart(
            { version: 1, axes: [], series: [{ id: "r", kind: "radar" }] },
            { r: [1, 2, 3] },
        );
        expect(
            model.run("slice.explode", { seriesId: "r", index: 0 }),
        ).toMatchObject({
            ok: false,
            error: { code: "refused" },
        });
        const bare = createChartModel(PIE);
        expect(
            bare.run("slice.explode", { seriesId: "share", index: 0 }),
        ).toMatchObject({
            ok: false,
            error: { code: "unknown_command" },
        });
        expect(POLAR_COMMANDS.map((entry) => entry.name)).toEqual([
            "slice.explode",
        ]);
    });
});

describe("radar", () => {
    it("places a vertex per value on its spoke, rings at nice ticks, an area per series", () => {
        const { engine } = chart(
            {
                version: 1,
                axes: [],
                series: [
                    { id: "a", kind: "radar" },
                    { id: "b", kind: "radar" },
                ],
            },
            { a: [10, 5, 10, 5], b: [2, 4, 6, 8] },
        );
        const layout = engine.get("view").layout;
        const a0 = layout?.markOf({ seriesId: "a", index: 0 });
        // 12 o'clock at the top value: the outer radius
        expect(a0?.x).toBeCloseTo(500);
        expect(a0?.y).toBeCloseTo(200 - 192);
        expect(
            layout?.guides.filter((guide) => guide.kind === "spoke"),
        ).toHaveLength(4);
        expect(
            layout?.guides.filter((guide) => guide.kind === "area"),
        ).toHaveLength(2);
        expect(
            layout?.guides.filter((guide) => guide.kind === "ring").at(-1)
                ?.value,
        ).toBe(10);
        engine.run("key", { key: "ArrowRight" });
        engine.run("key", { key: "ArrowDown" });
        expect(engine.get("focused-point")).toMatchObject({
            seriesId: "b",
            index: 0,
        });
    });
});

describe("gauge", () => {
    it("sweeps from -135° to the value, with bands, ticks and a needle", () => {
        const { engine } = chart(
            { version: 1, axes: [], series: [{ id: "g", kind: "gauge" }] },
            { g: [50] },
            { bands: [30, 70, 100] },
        );
        const layout = engine.get("view").layout;
        const value = layout?.marks[0]?.shape;
        expect(value?.type === "arc" && value.startAngle).toBeCloseTo(
            (-Math.PI * 3) / 4,
        );
        expect(value?.type === "arc" && value.endAngle).toBeCloseTo(0);
        expect(
            layout?.guides.filter((guide) => guide.kind === "band"),
        ).toHaveLength(3);
        expect(layout?.guides.some((guide) => guide.kind === "needle")).toBe(
            true,
        );
        expect(layout?.marks[0]?.fields?.share).toBeCloseTo(0.5);
    });
});

describe("polar bars and the rose", () => {
    it("stacks series radially in equal angle bands", () => {
        const { engine } = chart(
            {
                version: 1,
                axes: [],
                series: [
                    { id: "a", kind: "polar-bar" },
                    { id: "b", kind: "polar-bar" },
                ],
            },
            { a: [5, 5, 5, 5], b: [5, 0, 5, 5] },
            { max: 10 },
        );
        const layout = engine.get("view").layout;
        const b0 = layout?.markOf({ seriesId: "b", index: 0 })?.shape;
        expect(b0).toMatchObject({ innerRadius: 96, outerRadius: 192 });
        expect(b0?.type === "arc" && b0.endAngle).toBeCloseTo(Math.PI / 2);
        expect(layout?.markOf({ seriesId: "b", index: 1 })).toBeUndefined();
    });

    it("a rose's radius grows with the square root of the value", () => {
        const { engine } = chart(
            { version: 1, axes: [], series: [{ id: "r", kind: "polar-bar" }] },
            { r: [25, 100] },
            { max: 100, radiusScale: "sqrt" },
        );
        const marks = engine.get("view").layout?.marks ?? [];
        expect(marks[0]?.shape).toMatchObject({ outerRadius: 96 });
        expect(marks[1]?.shape).toMatchObject({ outerRadius: 192 });
    });
});
