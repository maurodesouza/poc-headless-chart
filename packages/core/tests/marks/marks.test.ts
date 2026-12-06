import { describe, expect, it } from "vitest";
import { navigateGroups } from "../../src/keyboard/navigate-groups.ts";
import { createLayoutView } from "../../src/marks/create-layout-view.ts";
import type { LayoutFrame, Mark, MarkShape } from "../../src/marks/mark.ts";
import {
    angleOf,
    inRings,
    inSweep,
    shapeDistance,
} from "../../src/marks/mark-hit.ts";
import { markPath } from "../../src/marks/mark-path.ts";

const FRAME: LayoutFrame = {
    x: 0,
    y: 0,
    width: 200,
    height: 200,
    cx: 100,
    cy: 100,
    radius: 100,
    innerRadius: 0,
};

const mark = (index: number, shape: MarkShape): Mark => ({
    seriesId: "s",
    index,
    shape,
    x: 0,
    y: 0,
    value: index,
});

describe("sector hit-testing", () => {
    it("measures angles clockwise from 12 o'clock", () => {
        expect(angleOf(0, 0, 0, -1)).toBeCloseTo(0);
        expect(angleOf(0, 0, 1, 0)).toBeCloseTo(Math.PI / 2);
        expect(angleOf(0, 0, -1, 0)).toBeCloseTo((Math.PI * 3) / 2);
    });

    it("accepts sweeps that cross 12 o'clock", () => {
        expect(inSweep(0.1, -0.5, 0.5)).toBe(true);
        expect(inSweep(Math.PI * 2 - 0.1, -0.5, 0.5)).toBe(true);
        expect(inSweep(1, -0.5, 0.5)).toBe(false);
    });

    it("hits a donut slice inside its radii and sweep only", () => {
        const slice: MarkShape = {
            type: "arc",
            cx: 100,
            cy: 100,
            innerRadius: 40,
            outerRadius: 80,
            startAngle: 0,
            endAngle: Math.PI / 2,
        };
        expect(shapeDistance(slice, 140, 60)).toBe(0); // up-right, radius ~57
        expect(shapeDistance(slice, 110, 95)).toBe(Number.POSITIVE_INFINITY); // the hole
        expect(shapeDistance(slice, 60, 60)).toBe(Number.POSITIVE_INFINITY); // up-left
    });
});

describe("polygons, polylines and ribbons", () => {
    it("fills even-odd: a hole is not inside", () => {
        const outer = Float64Array.of(0, 0, 10, 0, 10, 10, 0, 10);
        const hole = Float64Array.of(3, 3, 7, 3, 7, 7, 3, 7);
        expect(inRings([outer, hole], 1, 1)).toBe(true);
        expect(inRings([outer, hole], 5, 5)).toBe(false);
    });

    it("measures a polyline's distance less half its width", () => {
        const line: MarkShape = {
            type: "polyline",
            points: Float64Array.of(0, 0, 10, 0),
            width: 2,
        };
        expect(shapeDistance(line, 5, 0.5)).toBe(0);
        expect(shapeDistance(line, 5, 4)).toBeCloseTo(3);
    });

    it("follows a ribbon's curve, not its bounding box", () => {
        const ribbon: MarkShape = {
            type: "ribbon",
            x0: 0,
            y0: 0,
            x1: 100,
            y1: 100,
            thickness: 10,
        };
        expect(shapeDistance(ribbon, 50, 50)).toBe(0);
        expect(shapeDistance(ribbon, 2, 0)).toBe(0);
        expect(shapeDistance(ribbon, 10, 90)).toBeGreaterThan(20);
    });
});

describe("markPath", () => {
    it("draws a pie slice to the centre and a donut slice back along its hole", () => {
        const pie = markPath({
            type: "arc",
            cx: 0,
            cy: 0,
            innerRadius: 0,
            outerRadius: 10,
            startAngle: 0,
            endAngle: Math.PI / 2,
        });
        expect(pie).toBe("M0,-10A10,10 0 0 1 10,0L0,0Z");
        const donut = markPath({
            type: "arc",
            cx: 0,
            cy: 0,
            innerRadius: 5,
            outerRadius: 10,
            startAngle: 0,
            endAngle: Math.PI,
        });
        expect(donut).toContain("A5,5 0 0 0");
    });

    it("draws a full ring as two half arcs per circle, and nothing for an empty shape", () => {
        const ring = markPath({
            type: "arc",
            cx: 0,
            cy: 0,
            innerRadius: 5,
            outerRadius: 10,
            startAngle: 0,
            endAngle: Math.PI * 2,
        });
        expect(ring.match(/A/g)).toHaveLength(4);
        expect(
            markPath({ type: "rect", x: 0, y: 0, width: 0, height: 5 }),
        ).toBe("");
    });

    it("draws a candle's wick and body, and an OHLC bar's ticks", () => {
        const shape = {
            type: "candle" as const,
            x: 0,
            width: 10,
            open: 20,
            high: 0,
            low: 40,
            close: 10,
        };
        expect(markPath({ ...shape, style: "candle" })).toContain("h10");
        expect(markPath({ ...shape, style: "ohlc" })).toBe(
            "M5,0V40M0,20H5M5,10H10",
        );
    });
});

describe("createLayoutView", () => {
    const marks = [
        mark(0, { type: "rect", x: 0, y: 0, width: 100, height: 100 }),
        mark(1, { type: "rect", x: 50, y: 50, width: 100, height: 100 }),
        mark(2, { type: "circle", cx: 300, cy: 300, r: 2 }),
    ];
    const view = createLayoutView({ marks, frame: FRAME });

    it("hits the topmost mark (the last drawn)", () => {
        expect(view.hit(75, 75)?.index).toBe(1);
        expect(view.hit(10, 10)?.index).toBe(0);
    });

    it("hits a thin mark within the slop, and nothing farther", () => {
        expect(view.hit(305, 300)?.index).toBe(2);
        expect(view.hit(320, 300)).toBeNull();
    });

    it("finds a point's mark", () => {
        expect(view.markOf({ seriesId: "s", index: 2 })).toBe(marks[2]);
        expect(view.markOf({ seriesId: "t", index: 2 })).toBeUndefined();
    });
});

describe("navigateGroups", () => {
    const groups = [
        [0, 1, 2, 3].map((index) => ({ seriesId: "a", index })),
        [0, 1].map((index) => ({ seriesId: "b", index })),
    ];

    it("starts at the first point, walks a group and stops at its ends", () => {
        expect(navigateGroups(groups, "next-point", null)).toEqual({
            seriesId: "a",
            index: 0,
        });
        expect(
            navigateGroups(groups, "next-point", { seriesId: "a", index: 0 }),
        ).toEqual({ seriesId: "a", index: 1 });
        expect(
            navigateGroups(groups, "next-point", { seriesId: "a", index: 3 }),
        ).toBeNull();
        expect(
            navigateGroups(groups, "last-point", { seriesId: "a", index: 0 }),
        ).toEqual({ seriesId: "a", index: 3 });
    });

    it("moves between groups at the same place, clamped", () => {
        expect(
            navigateGroups(groups, "next-series", { seriesId: "a", index: 3 }),
        ).toEqual({ seriesId: "b", index: 1 });
        expect(
            navigateGroups(groups, "previous-series", {
                seriesId: "a",
                index: 0,
            }),
        ).toBeNull();
    });

    it("leaves the other actions to the engine", () => {
        expect(navigateGroups(groups, "select", null)).toBeUndefined();
    });
});
