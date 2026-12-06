// Epic E (#28): the canvas' big-scatter path. The exact frame is painted a chunk of points per
// frame and equals the direct paint; gesture steps are drawn from the points (Epic F,
// `gesture-scatter.test.ts`) or, before the index is ready, from the density pyramid, and the
// frame settles on the exact one when the gesture rests.
import { describe, expect, it } from "vitest";
import { input } from "../fixtures/fake-host.ts";
import {
    type ScatterPainterOptions,
    scatterPainter,
} from "../fixtures/scatter-painter.ts";

const setup = (points: number, options: ScatterPainterOptions = {}) =>
    scatterPainter(points, options);

describe("the canvas' progressive scatter", () => {
    it("paints the exact frame a chunk per frame, showing the points as they come, equal to the direct paint", () => {
        const direct = setup(60_000, { progressive: false });
        expect(direct.painter.get("paint-stats").pending).toBe(false);
        const chunked = setup(60_000, { progressive: 20_000, tick: 10 });
        // the first frame has the first chunk's points, and more is to come
        const first = chunked.painter.get("paint-stats");
        expect(first.pending).toBe(true);
        expect(first.rasterPoints).toBeGreaterThan(0);
        expect(first.rasterPoints).toBeLessThan(120_000);
        let frames = 0;
        while (chunked.painter.get("paint-stats").pending && frames < 50) {
            chunked.page.frame();
            frames++;
        }
        expect(frames).toBeGreaterThan(1);
        const done = chunked.painter.get("paint-stats");
        expect(done.pending).toBe(false);
        expect(done.rasterPoints).toBe(120_000);
        expect(chunked.pixels().equals(direct.pixels())).toBe(true);
    });

    it("stays on the direct paint below its threshold, or with `progressive: false`", () => {
        const small = setup(60_000, { progressive: 1_000_000, tick: 10 });
        expect(small.painter.get("paint-stats").pending).toBe(false);
        expect(small.painter.get("paint-stats").rasterPoints).toBe(120_000);
    });

    it("draws gesture steps from the points once the index is ready, then settles on the exact frame", () => {
        const chunked = setup(60_000, {
            progressive: 20_000,
            stepPoints: 30_000,
        });
        // the exact frame (the fake clock does not move: one chunk), then the indexes in idle time
        chunked.settle();
        expect(chunked.painter.get("paint-stats").pending).toBe(false);
        const wheel = () =>
            chunked.element.dispatchEvent(
                input("wheel", { clientX: 500, clientY: 200, deltaY: -40 }),
            );
        for (let step = 0; step < 5; step++) {
            wheel();
            chunked.fake.frame();
        }
        const during = chunked.painter.get("paint-stats");
        expect(during.sampledSteps + during.exactSteps).toBe(5);
        expect(during.pyramidFrames).toBe(0);
        expect(during.fallbackSteps).toBe(0);
        expect(during.stepsReady).toBe(true);
        expect(during.pending).toBe(false);
        // the gesture rests: the exact frame at the view it ended on
        chunked.fake.advance(200);
        chunked.settle();
        const settled = chunked.painter.get("paint-stats");
        expect(settled.previewing).toBe(false);
        expect(settled.pending).toBe(false);
        // the same picture as a direct paint at that view
        const direct = setup(60_000, { progressive: false });
        direct.model.run("viewport.zoom", {
            axisId: "x",
            domain: chunked.model.get("viewport").x as [number, number],
        });
        expect(chunked.pixels().equals(direct.pixels())).toBe(true);
    });

    it("falls back to Epic E's steps before the index is ready, and says so", () => {
        const chunked = setup(60_000, { progressive: 20_000, surfaces: true });
        // the exact frame is complete (one chunk: the clock does not move); no idle time yet
        expect(chunked.painter.get("paint-stats").pending).toBe(false);
        for (let step = 0; step < 3; step++) {
            chunked.element.dispatchEvent(
                input("wheel", { clientX: 500, clientY: 200, deltaY: -40 }),
            );
            chunked.fake.frame();
        }
        const stats = chunked.painter.get("paint-stats");
        expect(stats.fallbackSteps).toBe(3);
        expect(stats.stepsReady).toBe(false);
        expect(stats.sampledSteps + stats.exactSteps).toBe(0);
    });

    it("shows the new view's step at once on a change outside a gesture, then settles exact", () => {
        const chunked = setup(60_000, {
            progressive: 20_000,
            tick: 10,
            stepPoints: 20_000,
        });
        // the exact frame, then the pyramid and the indexes in idle time (a slice a frame or two)
        for (let i = 0; i < 200; i++) chunked.page.frame();
        expect(chunked.painter.get("paint-stats").pending).toBe(false);
        const before = chunked.pixels();
        const puts = chunked.canvas.named("putImageData").length;
        // a viewport command (a reset, a key): not a gesture step
        chunked.model.run("viewport.zoom", { axisId: "x", domain: [30, 70] });
        const now = chunked.painter.get("paint-stats");
        expect(now.pending).toBe(true);
        expect(now.sampledSteps).toBe(1);
        expect(chunked.canvas.named("putImageData").length).toBe(puts + 1);
        expect(chunked.pixels().equals(before)).toBe(false);
        for (let i = 0; i < 20; i++) chunked.page.frame();
        expect(chunked.painter.get("paint-stats").pending).toBe(false);
        const direct = setup(60_000, { progressive: false });
        direct.model.run("viewport.zoom", { axisId: "x", domain: [30, 70] });
        expect(chunked.pixels().equals(direct.pixels())).toBe(true);
    });

    it("cancels the exact frame under way when the paint function takes over", () => {
        const chunked = setup(60_000, { progressive: 20_000, tick: 10 });
        expect(chunked.painter.get("paint-stats").pending).toBe(true);
        chunked.painter.run("set-paint", { paint: () => {} });
        const puts = chunked.canvas.named("putImageData").length;
        for (let i = 0; i < 20; i++) chunked.page.frame();
        // no chunk of the token-mode frame lands over the paint function's
        expect(chunked.canvas.named("putImageData").length).toBe(puts);
    });
});
