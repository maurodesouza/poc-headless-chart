// Epic F (#32): a big canvas scatter's gesture steps are real points at their true size. Every
// point in view when they fit the step's budget (the exact frame's very pixels), a stable uniform
// sample otherwise; never a picture scaled up or a cell larger than a device pixel; the exact
// frame blends in when the gesture rests, except under reduced motion.
import { describe, expect, it } from "vitest";
import { input } from "../fixtures/fake-host.ts";
import {
    type ScatterPainterOptions,
    scatterPainter,
} from "../fixtures/scatter-painter.ts";

const POINTS = 60_000;

/** A big-scatter painter whose exact frame and idle work are done. */
function ready(options: ScatterPainterOptions = {}) {
    const chart = scatterPainter(POINTS, { progressive: 20_000, ...options });
    chart.settle();
    return chart;
}

/** A direct paint (no progressive path) of a viewport. */
function directAt(viewport: Record<string, readonly [number, number]>) {
    const direct = scatterPainter(POINTS, { progressive: false });
    for (const [axisId, domain] of Object.entries(viewport)) {
        direct.model.run("viewport.zoom", {
            axisId,
            domain: domain as [number, number],
        });
    }
    return direct.pixels();
}

const viewportOf = (chart: ReturnType<typeof scatterPainter>) =>
    chart.model.get("viewport") as Record<string, readonly [number, number]>;

const wheel = (
    chart: ReturnType<typeof scatterPainter>,
    deltaY: number,
    clientX = 500,
) => {
    chart.element.dispatchEvent(
        input("wheel", { clientX, clientY: 200, deltaY }),
    );
    chart.fake.frame();
};

/** The lit (non-transparent) pixels of an RGBA buffer, as a set of pixel offsets. */
const lit = (pixels: Buffer) => {
    const out = new Set<number>();
    for (let at = 0; at < pixels.length / 4; at++) {
        if ((pixels[at * 4 + 3] as number) > 0) out.add(at);
    }
    return out;
};

describe("big scatter gesture steps (Epic F)", () => {
    it("draws exactly the exact frame's pixels when the points in view fit the budget", () => {
        const chart = ready({ stepPoints: 50_000 });
        chart.model.run("viewport.zoom", { axisId: "x", domain: [45, 55] });
        chart.settle();
        const before = chart.painter.get("paint-stats").exactSteps;
        wheel(chart, -40);
        const stats = chart.painter.get("paint-stats");
        expect(stats.exactSteps).toBe(before + 1);
        expect(stats.sampleLevel).toBe(0);
        expect(stats.previewing).toBe(false);
        expect(stats.stepPoints).toBeLessThanOrEqual(50_000);
        expect(chart.pixels().equals(directAt(viewportOf(chart)))).toBe(true);
    });

    it("draws a sample within the budget at the overview, every pixel lit in the exact frame", () => {
        const chart = ready({ stepPoints: 10_000 });
        wheel(chart, -2);
        const stats = chart.painter.get("paint-stats");
        expect(stats.sampledSteps).toBe(1);
        expect(stats.sampleLevel).toBeGreaterThan(0);
        expect(stats.stepPoints).toBeGreaterThan(2_500);
        expect(stats.stepPoints).toBeLessThanOrEqual(10_000);
        const step = lit(chart.pixels());
        const exact = lit(directAt(viewportOf(chart)));
        expect(step.size).toBeGreaterThan(1000);
        for (const at of step) expect(exact.has(at)).toBe(true);
        // fewer pixels than the exact frame: a sample, not the whole cloud
        expect(step.size).toBeLessThan(exact.size);
    });

    it("never draws a picture scaled up, a pyramid cell or an old frame during zoom and pan", () => {
        const chart = ready({ stepPoints: 10_000, surfaces: true });
        chart.canvas.clear();
        for (let step = 0; step < 12; step++) wheel(chart, -60);
        chart.element.dispatchEvent(
            input("pointerdown", { clientX: 500, clientY: 200 }),
        );
        for (let x = 490; x > 400; x -= 10) {
            chart.element.dispatchEvent(
                input("pointermove", { clientX: x, clientY: 200 }),
            );
            chart.fake.frame();
        }
        chart.element.dispatchEvent(
            input("pointerup", { clientX: 400, clientY: 200 }),
        );
        const stats = chart.painter.get("paint-stats");
        expect(stats.sampledSteps + stats.exactSteps).toBeGreaterThan(15);
        expect(stats.pyramidFrames).toBe(0);
        expect(stats.fallbackSteps).toBe(0);
        // every step put its own pixels; no picture was drawn scaled onto the canvas
        expect(chart.canvas.named("drawImage")).toHaveLength(0);
    });

    it("keeps the same sample from one pan step to the next", () => {
        const chart = ready({ stepPoints: 10_000 });
        chart.model.run("viewport.zoom", { axisId: "x", domain: [20, 80] });
        chart.settle();
        chart.element.dispatchEvent(
            input("pointerdown", { clientX: 500, clientY: 200 }),
        );
        const steps: { pixels: Buffer; level: number }[] = [];
        for (const x of [490, 486, 482]) {
            chart.element.dispatchEvent(
                input("pointermove", { clientX: x, clientY: 200 }),
            );
            chart.fake.frame();
            const stats = chart.painter.get("paint-stats");
            steps.push({
                pixels: Buffer.from(chart.pixels()),
                level: stats.sampleLevel,
            });
        }
        const [, first, second] = steps;
        if (!first || !second) throw new Error("no steps");
        expect(first.level).toBeGreaterThan(0);
        expect(second.level).toBe(first.level);
        // 4 px left: the second step's pixel (x, y) is the first's (x + 4, y), inside the overlap
        const width = 200;
        const height = first.pixels.length / 4 / width;
        let compared = 0;
        let same = 0;
        for (let y = 0; y < height; y++) {
            for (let x = 8; x < width - 8; x++) {
                const a = ((first.pixels[(y * width + x + 4) * 4 + 3] ?? 0) >
                    0) as boolean;
                const b = ((second.pixels[(y * width + x) * 4 + 3] ?? 0) >
                    0) as boolean;
                if (a || b) {
                    compared++;
                    if (a === b) same++;
                }
            }
        }
        expect(compared).toBeGreaterThan(500);
        expect(same).toBe(compared);
    });

    it("blends the exact frame in when the gesture rests on a sampled step", () => {
        const chart = ready({ stepPoints: 10_000, surfaces: true });
        wheel(chart, -2);
        expect(chart.painter.get("paint-stats").previewing).toBe(true);
        // the gesture rests: the exact frame, then the blend
        chart.fake.advance(200);
        for (let i = 0; i < 10; i++) {
            chart.page.frame();
            if (chart.painter.get("paint-stats").blending) break;
        }
        expect(chart.painter.get("paint-stats").blending).toBe(true);
        chart.advance(75);
        chart.page.frame();
        const halfway = chart.canvas
            .named("drawImage")
            .map((call) => call.globalAlpha);
        expect(halfway.some((alpha) => alpha > 0 && alpha < 1)).toBe(true);
        chart.advance(100);
        chart.page.frame();
        const stats = chart.painter.get("paint-stats");
        expect(stats.blending).toBe(false);
        expect(stats.blends).toBe(1);
        expect(stats.previewing).toBe(false);
        // it ends on the exact frame itself
        expect(chart.pixels().equals(directAt(viewportOf(chart)))).toBe(true);
    });

    it("puts the exact frame at once under reduced motion", () => {
        const chart = ready({
            stepPoints: 10_000,
            surfaces: true,
            reducedMotion: true,
        });
        wheel(chart, -2);
        chart.fake.advance(200);
        for (let i = 0; i < 10; i++) {
            chart.page.frame();
            expect(chart.painter.get("paint-stats").blending).toBe(false);
        }
        const stats = chart.painter.get("paint-stats");
        expect(stats.blends).toBe(0);
        expect(stats.previewing).toBe(false);
        expect(chart.pixels().equals(directAt(viewportOf(chart)))).toBe(true);
    });

    it("draws steps from the points below the progressive threshold too (no scaled preview)", () => {
        const chart = scatterPainter(POINTS, {
            progressive: false,
            stepPoints: 10_000,
            surfaces: true,
        });
        chart.settle();
        chart.canvas.clear();
        for (let step = 0; step < 6; step++) wheel(chart, -60);
        const stats = chart.painter.get("paint-stats");
        expect(stats.sampledSteps + stats.exactSteps).toBe(6);
        expect(chart.canvas.named("drawImage")).toHaveLength(0);
        chart.fake.advance(200);
        chart.advance(1000);
        for (let i = 0; i < 10; i++) {
            chart.page.frame();
            chart.advance(200);
        }
        expect(chart.painter.get("paint-stats").previewing).toBe(false);
        expect(chart.painter.get("paint-stats").blending).toBe(false);
    });

    it("never previews a scatter scaled up before its index is ready: it paints exactly", () => {
        const chart = scatterPainter(POINTS, {
            progressive: false,
            surfaces: true,
        });
        // no idle time yet: the index is not ready
        wheel(chart, -60);
        const zoomIn = chart.painter.get("paint-stats");
        expect(zoomIn.previews).toBe(0);
        expect(zoomIn.previewing).toBe(false);
        // a zoom out shrinks the picture: a preview may stand for it
        wheel(chart, 120);
        expect(chart.painter.get("paint-stats").previews).toBe(1);
    });
});
