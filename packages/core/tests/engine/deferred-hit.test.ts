// Epic E (#27, #28): a big scatter series' hit index is built after the first frame, in idle
// time; until then the hit test answers "not ready" (no target), never a wrong point. And a zoom
// gesture runs no hit test per step.
import { describe, expect, it } from "vitest";
import { createChartData } from "../../src/data/create-chart-data.ts";
import { dataExtentOf } from "../../src/data/data-extent-of.ts";
import { createChartEngine } from "../../src/engine/chart-engine.ts";
import {
    DEFERRED_INDEX_LENGTH,
    scatterIndexOf,
} from "../../src/engine/hover-at.ts";
import type { ChartDocument } from "../../src/model/chart-types.ts";
import { createChartModel } from "../../src/model/create-chart-model.ts";
import { createFakeHost, fakeElement, input } from "../fixtures/fake-host.ts";

const DOCUMENT: ChartDocument = {
    version: 1,
    axes: [
        { id: "x", dimension: "x", scale: "linear" },
        { id: "y", dimension: "y", scale: "linear" },
    ],
    series: [
        { id: "big", kind: "scatter", xAxisId: "x", yAxisId: "y" },
        { id: "small", kind: "scatter", xAxisId: "x", yAxisId: "y" },
    ],
};

/** A seeded generator, so a failure replays. */
function seeded(seed: number) {
    let state = seed;
    return () => {
        state = (state * 16807) % 2147483647;
        return state / 2147483647;
    };
}

/** A big series (past the deferral length) and a small one, attached to a fake page. */
function setup() {
    const next = seeded(5);
    const data = createChartData();
    const big = DEFERRED_INDEX_LENGTH + 1000;
    data.set(
        "big",
        {
            x: new Float64Array(big).map(() => next() * 100),
            y: new Float64Array(big).map(() => next() * 100),
        },
        { sorted: false },
    );
    data.set(
        "small",
        {
            x: new Float64Array(100).map(() => next() * 100),
            y: new Float64Array(100).map(() => next() * 100),
        },
        { sorted: false },
    );
    const model = createChartModel(DOCUMENT, { extentOf: dataExtentOf(data) });
    const fake = createFakeHost();
    const engine = createChartEngine({ model, data, host: fake.host });
    const element = fakeElement();
    const detach = engine.adapter.attach(element);
    return { data, model, engine, fake, element, detach };
}

/** The nearest point of both series to a pixel, by brute force. */
function nearest(
    engine: ReturnType<typeof setup>["engine"],
    data: ReturnType<typeof setup>["data"],
    px: number,
    py: number,
) {
    const view = engine.get("view");
    const xScale = view.axisBy.x?.scale;
    const yScale = view.axisBy.y?.scale;
    if (!xScale || xScale.kind === "band" || !yScale || yScale.kind === "band")
        throw new Error("no scales");
    let best: { seriesId: string; index: number } | null = null;
    let bestDistance = 24 * 24;
    for (const seriesId of ["big", "small"]) {
        const stored = data.get(seriesId);
        if (!stored) continue;
        for (let i = 0; i < stored.length; i++) {
            const dx = xScale.map(stored.x[i] as number) - px;
            const dy = yScale.map(stored.y[i] as number) - py;
            const distance = dx * dx + dy * dy;
            if (distance < bestDistance) {
                bestDistance = distance;
                best = { seriesId, index: i };
            }
        }
    }
    return best;
}

describe("the deferred hit index", () => {
    it("is not built before the first frame, and the hover has no target until it is", () => {
        const { data, engine, fake } = setup();
        const stored = data.get("big");
        if (!stored) throw new Error("no data");
        // the first frame: the view is computed and painted, the index does not exist yet
        engine.get("view");
        fake.frame();
        expect(scatterIndexOf(stored).built).toBe(false);
        expect(engine.is("hit-ready")).toBe(false);
        // a hover now is in the plot but has no target: not a wrong point, no point
        engine.run("hover-at", { x: 500, y: 200 });
        expect(engine.get("hover")).toEqual({ x: 500, y: 200, target: null });
        expect(scatterIndexOf(stored).built).toBe(false);
        // idle time (here: a frame, then a timer) builds it, and says so
        const changes: string[] = [];
        engine.subscribe((change) => changes.push(change));
        for (let i = 0; i < 20 && !engine.is("hit-ready"); i++) {
            fake.frame();
            fake.advance(1);
        }
        expect(engine.is("hit-ready")).toBe(true);
        expect(scatterIndexOf(stored).built).toBe(true);
        expect(changes).toContain("hover");
        // the resting pointer got its true nearest point
        const expected = nearest(engine, data, 500, 200);
        expect(engine.get("hover")?.target).toMatchObject(expected ?? {});
    });

    it("a click before it is ready selects nothing and keeps the selection", () => {
        const { model, engine, element } = setup();
        model.run("selection.set", {
            points: [{ seriesId: "small", index: 3 }],
        });
        expect(engine.is("hit-ready")).toBe(false);
        element.dispatchEvent(
            input("pointerdown", { clientX: 500, clientY: 200 }),
        );
        element.dispatchEvent(
            input("pointerup", { clientX: 500, clientY: 200 }),
        );
        expect(model.get("selection")).toEqual([
            { seriesId: "small", index: 3 },
        ]);
    });

    it("small series build on the first query, as before", () => {
        const data = createChartData();
        data.set(
            "small",
            {
                x: new Float64Array([1, 2, 3]),
                y: new Float64Array([1, 2, 3]),
            },
            { sorted: false },
        );
        const model = createChartModel(
            { ...DOCUMENT, series: DOCUMENT.series.slice(1) },
            { extentOf: dataExtentOf(data) },
        );
        const fake = createFakeHost();
        const engine = createChartEngine({ model, data, host: fake.host });
        engine.adapter.attach(fakeElement());
        expect(engine.is("hit-ready")).toBe(true);
        const view = engine.get("view");
        const xScale = view.axisBy.x?.scale;
        const yScale = view.axisBy.y?.scale;
        if (
            !xScale ||
            xScale.kind === "band" ||
            !yScale ||
            yScale.kind === "band"
        )
            throw new Error("no scales");
        engine.run("hover-at", { x: xScale.map(2), y: yScale.map(2) });
        expect(engine.get("hover")?.target).toMatchObject({
            seriesId: "small",
            index: 1,
        });
    });
});

describe("a zoom gesture and the hit test", () => {
    it("runs no hit test during the zoom, and hovers again when it ends", () => {
        const { engine, element, fake } = setup();
        for (let i = 0; i < 20 && !engine.is("hit-ready"); i++) {
            fake.frame();
            fake.advance(1);
        }
        element.dispatchEvent(
            input("pointermove", { clientX: 500, clientY: 200 }),
        );
        fake.frame();
        expect(engine.get("hover")?.x).toBe(500);
        const hovers: (number | undefined)[] = [];
        engine.subscribe((change) => {
            if (change === "hover") hovers.push(engine.get("hover")?.x);
        });
        for (let step = 0; step < 5; step++) {
            element.dispatchEvent(
                input("wheel", { clientX: 500, clientY: 200, deltaY: -20 }),
            );
            fake.frame();
        }
        // the hover went away when the zoom began, and no step brought it back
        expect(engine.is("zooming")).toBe(true);
        expect(engine.get("hover")).toBeNull();
        expect(hovers).toEqual([undefined]);
        // the wheel rests: the gesture ends and the pointer hovers again
        fake.advance(200);
        fake.frame();
        expect(engine.is("zooming")).toBe(false);
        expect(engine.get("hover")?.x).toBe(500);
    });
});
