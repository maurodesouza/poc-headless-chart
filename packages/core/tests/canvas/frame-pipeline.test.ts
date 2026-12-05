// The canvas frame pipeline of Epic C: the zoom preview (transform, then refine), the level of
// detail for dense points (the same pixels, the real points for hits and keys), and the envelope
// fill of downsampled lines.
import { describe, expect, it } from "vitest";
import type { OffPageCanvas } from "../../src/canvas/canvas-host.ts";
import { createCanvasPainter } from "../../src/canvas/create-canvas-painter.ts";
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

/** A canvas host that can make off-page canvases (the preview's copy), recording their calls. */
function previewHost(style: Record<string, string>) {
    const canvasHost = fakeCanvasHost(style);
    const surfaces: ReturnType<typeof fakeCanvas>[] = [];
    const host = {
        ...canvasHost.host,
        createCanvas: (width: number, height: number): OffPageCanvas => {
            const surface = fakeCanvas();
            surface.canvas.width = width;
            surface.canvas.height = height;
            surfaces.push(surface);
            return surface.canvas as unknown as OffPageCanvas;
        },
    };
    return { ...canvasHost, host, surfaces };
}

function lines() {
    const { model, data } = createFixture();
    const fake = createFakeHost();
    const engine = createChartEngine({ model, data, host: fake.host });
    engine.adapter.setLayout({ insets: INSETS });
    const element = fakeElement();
    engine.adapter.attach(element);
    const canvasHost = previewHost({ ...STYLE });
    const canvas = fakeCanvas();
    const painter = createCanvasPainter({
        engine,
        model,
        canvas: canvas.canvas,
        host: canvasHost.host,
    });
    /** one wheel step at x = 500, committed in the engine's frame */
    const wheel = (deltaY: number) => {
        element.dispatchEvent(input("wheel", { clientX: 500, deltaY }));
        fake.frame();
    };
    return { model, engine, fake, canvasHost, canvas, painter, wheel };
}

describe("the zoom preview (transform, then refine)", () => {
    it("draws a wheel step as the last exact frame scaled about the pointer, at once", () => {
        const { canvas, painter, wheel, canvasHost } = lines();
        // the exact frame was copied off the page
        expect(canvasHost.surfaces).toHaveLength(1);
        expect(canvasHost.surfaces[0]?.named("drawImage")).toHaveLength(1);
        canvas.clear();
        wheel(-20);
        const stats = painter.get("paint-stats");
        expect(stats.previewing).toBe(true);
        expect(stats.previews).toBe(1);
        // no path traced: one drawImage under a transform that scales about x = 500
        expect(canvas.named("stroke")).toHaveLength(0);
        expect(canvas.named("drawImage")).toHaveLength(1);
        const [sx, , , sy, tx, ty] = (canvas.named("setTransform").at(-1)
            ?.args ?? []) as number[];
        expect(sx).toBeCloseTo(Math.exp(20 * 0.0015), 6);
        expect(sy).toBe(1);
        expect(ty).toBe(0);
        // the pointer's pixel stays put: 500 × sx + tx = 500
        expect(500 * (sx as number) + (tx as number)).toBeCloseTo(500, 6);
    });

    it("paints exactly two frames after the gesture's last step", () => {
        const { canvas, painter, wheel, canvasHost } = lines();
        wheel(-20);
        canvas.clear();
        canvasHost.frame();
        expect(painter.get("paint-stats").previewing).toBe(true);
        canvasHost.frame();
        expect(painter.get("paint-stats").previewing).toBe(false);
        expect(canvas.named("stroke").length).toBeGreaterThan(0);
        // and copies the new exact frame for the next preview
        expect(canvasHost.surfaces[0]?.named("drawImage")).toHaveLength(2);
    });

    it("keeps previewing while the steps keep coming, until the drift is too large", () => {
        const { canvas, painter, wheel, canvasHost } = lines();
        // each step 3 % closer: the eighth passes ×1.25 from the exact frame
        let exactPaints = 0;
        for (let step = 0; step < 10; step++) {
            canvas.clear();
            wheel(-20);
            canvasHost.frame();
            if (canvas.named("stroke").length > 0) exactPaints++;
        }
        expect(exactPaints).toBe(1);
        expect(painter.get("paint-stats").previews).toBe(9);
    });

    it("paints exactly for a zoom that is not a gesture (a command, a synced chart)", () => {
        const { model, canvas, painter } = lines();
        canvas.clear();
        model.run(
            "viewport.zoom",
            { axisId: "x", factor: 0.9, around: 500_000 },
            { transient: true },
        );
        expect(painter.get("paint-stats").previewing).toBe(false);
        expect(canvas.named("stroke").length).toBeGreaterThan(0);
    });

    it("never previews without an off-page canvas, or when turned off", () => {
        const { model, data } = createFixture();
        const fake = createFakeHost();
        const engine = createChartEngine({ model, data, host: fake.host });
        const element = fakeElement();
        engine.adapter.attach(element);
        const plain = createCanvasPainter({
            engine,
            model,
            canvas: fakeCanvas().canvas,
            host: fakeCanvasHost({ ...STYLE }).host,
        });
        const off = createCanvasPainter({
            engine,
            model,
            canvas: fakeCanvas().canvas,
            host: previewHost({ ...STYLE }).host,
            preview: false,
        });
        element.dispatchEvent(input("wheel", { clientX: 500, deltaY: -20 }));
        fake.frame();
        expect(plain.get("paint-stats").previews).toBe(0);
        expect(off.get("paint-stats").previews).toBe(0);
    });
});

/** Two clusters of `points` square points each, on a 200 × 100 plot. */
function dense(points: number, options: { levelOfDetail?: boolean } = {}) {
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
    // a 1000 × 400 element, insets leaving a 200 × 100 plot
    engine.adapter.setLayout({
        insets: { top: 150, bottom: 150, start: 400, end: 400 },
    });
    engine.adapter.attach(fakeElement());
    const canvas = fakeCanvas({ pixels: true });
    const painter = createCanvasPainter({
        engine,
        model,
        canvas: canvas.canvas,
        host: fakeCanvasHost({
            "--chart-series-a-color": "#ff0000",
            "--chart-series-b-color": "#0000ff",
            "--chart-point-size": "1",
            "--chart-unselected-opacity": "0.25",
        }).host,
        ...options,
    });
    const pixels = () =>
        (
            canvas.named("putImageData").at(-1)?.args[0] as
                | { data: Uint8ClampedArray }
                | undefined
        )?.data ?? new Uint8ClampedArray();
    return { model, data, engine, painter, pixels };
}

describe("level of detail", () => {
    it("aggregates points that outnumber the plot's pixels, painting the same pixels", () => {
        const lod = dense(15_000);
        const exact = dense(15_000, { levelOfDetail: false });
        expect(lod.painter.get("paint-stats").densityCells).toBeGreaterThan(0);
        expect(exact.painter.get("paint-stats").densityCells).toBe(0);
        expect(
            Buffer.from(lod.pixels()).equals(Buffer.from(exact.pixels())),
        ).toBe(true);
        // fewer points than pixels: drawn point by point
        expect(dense(5000).painter.get("paint-stats").densityCells).toBe(0);
    });

    it("leaves hit-testing, selection and the keyboard on the real points", () => {
        const { engine, model, data, painter } = dense(15_000);
        expect(painter.get("paint-stats").densityCells).toBeGreaterThan(0);
        const view = engine.get("view");
        engine.run("hover-at", { x: 512.3, y: 207.9 });
        const target = engine.get("hover")?.target;
        expect(target).toBeDefined();
        // the hit is the nearest real point, with its own values and pixels
        let best = { id: "", index: -1, distance: Number.POSITIVE_INFINITY };
        for (const series of view.series) {
            const stored = data.get(series.seriesId);
            const x = view.axisBy.x?.scale;
            const y = view.axisBy.y?.scale;
            if (!stored || !x || x.kind === "band" || !y || y.kind === "band")
                continue;
            for (let i = 0; i < stored.length; i++) {
                const d = Math.hypot(
                    x.map(stored.x[i] as number) - 512.3,
                    y.map(stored.y[i] as number) - 207.9,
                );
                if (d < best.distance)
                    best = { id: series.seriesId, index: i, distance: d };
            }
        }
        expect(target?.seriesId).toBe(best.id);
        expect(target?.index).toBe(best.index);
        expect(target?.x).toBe(data.get(best.id)?.x[best.index]);
        // a click selects that real point
        model.run("selection.set", {
            points: [{ seriesId: best.id, index: best.index }],
        });
        expect(model.get("selection")).toEqual([
            { seriesId: best.id, index: best.index },
        ]);
        // the keyboard walks real points too
        engine.run("key", { key: "ArrowRight" });
        const focused = engine.get("focused-point");
        expect(focused).not.toBeNull();
        if (focused) {
            expect(focused.x).toBe(
                data.get(focused.seriesId)?.x[focused.index],
            );
            expect(focused.y).toBe(
                data.get(focused.seriesId)?.y[focused.index],
            );
        }
    });

    it("draws point by point while a selection fades some series (translucent)", () => {
        const { model, painter } = dense(15_000);
        model.run("selection.set", { points: [{ seriesId: "a", index: 0 }] });
        expect(painter.get("paint-stats").densityCells).toBe(0);
    });
});

describe("downsampled lines", () => {
    it("are filled as the ink of their stroke per pixel column, not stroked", () => {
        const { model, data } = createFixture(20_000);
        const fake = createFakeHost();
        const engine = createChartEngine({ model, data, host: fake.host });
        engine.adapter.setLayout({ insets: INSETS });
        engine.adapter.attach(fakeElement());
        const canvas = fakeCanvas();
        createCanvasPainter({
            engine,
            model,
            canvas: canvas.canvas,
            host: fakeCanvasHost({ ...STYLE }).host,
        });
        expect(
            engine.get("view").series.every((series) => series.downsampled),
        ).toBe(true);
        expect(canvas.named("stroke")).toHaveLength(0);
        // two lines and an area's edge as envelopes, the area's own fill
        expect(canvas.named("fill")).toHaveLength(4);
        // per line (and the area's edge), a rectangle per stretch of each half-pixel column of the
        // 940 px plot (the clip is one more); only the area's own fill is a path of its points
        expect(canvas.named("moveTo")).toHaveLength(1);
        const rects = canvas.named("rect").length;
        expect(rects).toBeGreaterThan(3 * 2 * 900);
        expect(rects).toBeLessThan(3 * 4 * 940);
    });
});
