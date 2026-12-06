import { describe, expect, it } from "vitest";
import {
    createMarksPainter,
    type MarkStyle,
} from "../../src/canvas/create-marks-painter.ts";
import { paintBuffers, resolveLooks } from "../../src/canvas/paint-buffers.ts";
import {
    affineTransform,
    identityTransform,
} from "../../src/coord/view-transform.ts";
import { isBufferView } from "../../src/marks/create-buffer-view.ts";
import {
    createMarkBuffersBuilder,
    marksToBuffers,
} from "../../src/marks/create-mark-buffers-builder.ts";
import type { Mark } from "../../src/marks/mark.ts";
import { materializeMark } from "../../src/marks/materialize-mark.ts";
import {
    type ContextCall,
    fakeCanvas,
    fakeCanvasHost,
    fakeContext,
} from "../fixtures/fake-canvas.ts";
import { input } from "../fixtures/fake-host.ts";
import { everyShapeMarks, familyViews } from "../fixtures/family-views.ts";
import { referencePaint } from "../fixtures/reference-marks.ts";
import { drag, shapesChart, wheel } from "../fixtures/shapes-chart.ts";

const LOOKS: MarkStyle[] = [
    { fill: "red" },
    { fill: "blue", stroke: "white", lineWidth: 2 },
    { stroke: "green", lineWidth: 3, opacity: 0.5 },
];
const styleOf = (mark: Mark) => LOOKS[mark.index % 3] ?? null;

/** the calls as numbers rounded to 1e-6, so float noise does not count */
const plain = (calls: readonly ContextCall[]) =>
    calls.map((call) => ({
        ...call,
        args: call.args.map((arg) =>
            typeof arg === "number" ? Math.round(arg * 1e6) / 1e6 : arg,
        ),
    }));

describe("the buffer painter", () => {
    it("draws every shape kind as the direct paint of its marks does, on every family", () => {
        for (const { name, view } of [
            ...familyViews(),
            {
                name: "moved",
                view: { marks: everyShapeMarks() },
            },
        ]) {
            const direct = fakeContext();
            referencePaint(direct.context, view.marks, styleOf);
            const buffered = fakeContext();
            const buffers = marksToBuffers(view.marks);
            // no level of detail: the very same calls
            paintBuffers(
                buffered.context,
                buffers,
                resolveLooks(buffers, styleOf),
                {
                    transform: identityTransform(),
                    pixelRatio: 1e9,
                },
            );
            expect(plain(buffered.calls), name).toEqual(plain(direct.calls));
        }
    });

    it("draws through a transform as the direct paint of the moved marks", () => {
        const buffers = marksToBuffers(everyShapeMarks());
        const transform = affineTransform(1.5, -20, 1.5, 10);
        const moved = buffers.runs.flatMap((run) =>
            Array.from({ length: run.length }, (_, i) =>
                materializeMark(buffers, run, i, transform),
            ),
        );
        const direct = fakeContext();
        referencePaint(direct.context, moved, styleOf);
        const buffered = fakeContext();
        paintBuffers(
            buffered.context,
            buffers,
            resolveLooks(buffers, styleOf),
            {
                transform,
                pixelRatio: 1e9,
            },
        );
        expect(plain(buffered.calls)).toEqual(plain(direct.calls));
    });

    it("stamps sub-pixel points, skips sub-pixel vertices and culls what is out of the clip", () => {
        const builder = createMarkBuffersBuilder();
        builder.mark("s", 0, 10, 10, 0).circle(10, 10, 0.4);
        builder.mark("s", 1, 500, 10, 0).circle(500, 10, 3);
        builder
            .mark("s", 2, 0, 0, 0)
            .polyline(Float64Array.of(0, 0, 0.1, 0.1, 0.2, 0.1, 10, 10), 1);
        const buffers = builder.finish();
        const recorder = fakeContext();
        const stats = paintBuffers(
            recorder.context,
            buffers,
            resolveLooks(buffers, () => LOOKS[0] as MarkStyle),
            {
                transform: identityTransform(),
                clip: { left: 0, top: 0, right: 100, bottom: 100 },
            },
        );
        expect(stats).toMatchObject({ marks: 2, culled: 1, simplified: 3 });
        expect(recorder.named("rect")).toHaveLength(1);
        expect(recorder.named("arc")).toHaveLength(0);
        // the polyline keeps its ends
        expect(recorder.named("lineTo").map((call) => call.args)).toEqual([
            [10, 10],
        ]);
    });

    it("draws a stable sample: the same marks at a level, fewer at the next", () => {
        const builder = createMarkBuffersBuilder();
        for (let i = 0; i < 4000; i++) {
            builder
                .mark("s", i, i, i, 0)
                .rect(i % 100, Math.floor(i / 100), 1, 1);
        }
        const buffers = builder.finish();
        const looks = resolveLooks(buffers, () => LOOKS[0] as MarkStyle);
        const at = (level: number) => {
            const recorder = fakeContext();
            paintBuffers(recorder.context, buffers, looks, {
                transform: identityTransform(),
                level,
            });
            return recorder.named("rect").map((call) => call.args.join());
        };
        const one = at(1);
        const two = at(2);
        expect(one.length).toBeGreaterThan(1500);
        expect(one.length).toBeLessThan(2500);
        expect(two.every((rect) => one.includes(rect))).toBe(true);
        expect(at(1)).toEqual(one);
    });
});

describe("the marks painter on the pipeline", () => {
    function painted(
        options: { stepMarks?: number; reducedMotion?: boolean } = {},
    ) {
        const chart = shapesChart();
        const canvas = fakeCanvas();
        const overlay = fakeCanvas();
        const surfaces: ReturnType<typeof fakeCanvas>[] = [];
        const canvasHost = fakeCanvasHost();
        const host = {
            ...canvasHost.host,
            reducedMotion: () => options.reducedMotion ?? false,
            createCanvas: (width: number, height: number) => {
                const surface = fakeCanvas();
                surface.canvas.width = width;
                surface.canvas.height = height;
                surfaces.push(surface);
                return surface.canvas as unknown as ReturnType<
                    NonNullable<typeof canvasHost.host.createCanvas>
                >;
            },
        };
        const painter = createMarksPainter({
            engine: chart.engine,
            canvas: canvas.canvas,
            overlay: overlay.canvas,
            model: chart.model,
            host,
            style: (mark) => LOOKS[mark.index % 2] ?? null,
            ...(options.stepMarks !== undefined
                ? { stepMarks: options.stepMarks }
                : {}),
        });
        return { ...chart, canvas, overlay, surfaces, painter, canvasHost };
    }

    it("reads the app's style again on a repaint, through an adapter's stable wrapper", () => {
        const chart = shapesChart();
        const canvas = fakeCanvas();
        let style = (_mark: Mark): MarkStyle | null => ({ fill: "red" });
        const red: MarkStyle = { fill: "red" };
        const blue: MarkStyle = { fill: "blue" };
        style = () => red;
        const painter = createMarksPainter({
            engine: chart.engine,
            canvas: canvas.canvas,
            host: fakeCanvasHost().host,
            style: (mark) => style(mark),
        });
        const fills = () => canvas.named("fill").map((call) => call.fillStyle);
        expect(new Set(fills())).toEqual(new Set(["red"]));
        canvas.clear();
        style = () => blue;
        painter.repaint();
        expect(new Set(fills())).toEqual(new Set(["blue"]));
    });

    it("paints gesture steps from the buffers, never a stretched picture", () => {
        const chart = painted();
        const first = chart.painter.stats();
        chart.canvas.clear();
        wheel(chart.engine, chart.element, chart.fake);
        drag(chart.element, chart.fake);
        const stats = chart.painter.stats();
        expect(stats.exactSteps).toBeGreaterThan(5);
        expect(stats.sampledSteps).toBe(0);
        expect(stats.paints).toBeGreaterThan(first.paints + 5);
        // every step traced the marks again; no picture was drawn scaled
        expect(chart.canvas.named("arc").length).toBeGreaterThan(5);
        for (const call of chart.canvas.named("drawImage")) {
            expect(call.args).toHaveLength(3);
        }
        for (const call of chart.canvas.named("setTransform")) {
            expect([call.args[0], call.args[3]]).toEqual(
                call.args[0] === 1 ? [1, 1] : [call.args[0], call.args[0]],
            );
        }
    });

    it("makes no mark as an object to paint a step: it reads only the buffers", () => {
        const chart = painted();
        const view = chart.engine.get("view").layout;
        if (!view || !isBufferView(view)) throw new Error("not a buffer view");
        const before = view.materialized();
        wheel(chart.engine, chart.element, chart.fake);
        drag(chart.element, chart.fake);
        expect(view.materialized()).toBe(before);
    });

    it("samples past the step's budget, then blends the exact frame in at rest", () => {
        const chart = painted({ stepMarks: 2 });
        wheel(chart.engine, chart.element, chart.fake);
        const stats = chart.painter.stats();
        expect(stats.sampledSteps).toBeGreaterThan(0);
        expect(stats.stepLevel).toBeGreaterThan(0);
        expect(stats.stepMarks).toBeLessThan(10);
        chart.canvasHost.frame();
        chart.canvasHost.frame();
        expect(chart.painter.stats().blends).toBe(1);
        for (const call of chart.canvas.named("drawImage")) {
            expect(call.args).toHaveLength(3);
        }
    });

    it("puts the exact frame at once under reduced motion", () => {
        const chart = painted({ stepMarks: 2, reducedMotion: true });
        wheel(chart.engine, chart.element, chart.fake);
        expect(chart.painter.stats().blends).toBe(0);
        expect(chart.canvas.named("drawImage")).toHaveLength(0);
        expect(chart.painter.stats().marks).toBeGreaterThan(
            chart.painter.stats().stepMarks,
        );
    });

    it("repaints only the overlay on a hover", () => {
        const chart = painted();
        const view = chart.engine.get("view").layout;
        if (!view || !isBufferView(view)) throw new Error("no buffer view");
        const rect = view.markOf({ seriesId: "s", index: 1 });
        if (rect?.shape.type !== "rect") throw new Error("no rect");
        const before = chart.painter.stats();
        chart.canvas.clear();
        chart.overlay.clear();
        chart.element.dispatchEvent(
            input("pointermove", {
                clientX: rect.shape.x + 5,
                clientY: rect.shape.y + 5,
            }),
        );
        chart.fake.frame();
        expect(chart.engine.get("hover")?.target?.index).toBe(1);
        const after = chart.painter.stats();
        expect(after.paints).toBe(before.paints);
        expect(after.overlayPaints).toBeGreaterThan(before.overlayPaints);
        expect(chart.canvas.calls).toHaveLength(0);
        expect(chart.overlay.named("rect")).toHaveLength(1);
    });

    it("paints a big exact frame a chunk at a time off the page, and shows it complete", () => {
        const chart = shapesChart();
        const canvas = fakeCanvas();
        const canvasHost = fakeCanvasHost();
        let clock = 0;
        const surface = fakeCanvas();
        const painter = createMarksPainter({
            engine: chart.engine,
            canvas: canvas.canvas,
            host: {
                ...canvasHost.host,
                // every chunk spends the frame's budget
                now: () => (clock += 10),
                createCanvas: () =>
                    surface.canvas as unknown as ReturnType<
                        NonNullable<typeof canvasHost.host.createCanvas>
                    >,
            },
            progressiveMarks: 3,
            style: () => LOOKS[0] as MarkStyle,
        });
        expect(canvas.named("drawImage")).toHaveLength(0);
        while (canvasHost.pendingFrames() > 0) canvasHost.frame();
        const stats = painter.stats();
        expect(stats.progressiveFrames).toBe(1);
        expect(stats.chunks).toBeGreaterThan(1);
        expect(stats.marks).toBe(10);
        expect(canvas.named("drawImage")).toHaveLength(1);
        expect(canvas.named("drawImage")[0]?.args).toHaveLength(3);
    });
});
