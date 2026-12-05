import { describe, expect, it } from "vitest";
import { areaPath } from "../../src/geometry/area-path.ts";
import { barRects } from "../../src/geometry/bar-rects.ts";
import { inlineRange } from "../../src/geometry/inline-range.ts";
import { linePath } from "../../src/geometry/line-path.ts";
import { projectPoints } from "../../src/geometry/project-points.ts";
import { createBandScale } from "../../src/scale/create-band-scale.ts";
import { createLinearScale } from "../../src/scale/create-linear-scale.ts";

const x = new Float64Array([0, 1, 2, 3, 4]);
const y = new Float64Array([0, 10, Number.NaN, 30, 40]);
const xScale = createLinearScale({ domain: [0, 4], range: [0, 400] });
const yScale = createLinearScale({ domain: [0, 40], range: [200, 0] });

describe("projectPoints", () => {
    it("projects into an interleaved Float32Array, NaN kept", () => {
        const points = projectPoints(x, y, 5, xScale, yScale);
        expect(points).toBeInstanceOf(Float32Array);
        expect([...points.subarray(0, 4)]).toEqual([0, 200, 100, 150]);
        expect(points[5]).toBeNaN();
    });

    it("reuses an output buffer that is large enough", () => {
        const out = new Float32Array(20);
        expect(projectPoints(x, y, 5, xScale, yScale, out)).toBe(out);
    });
});

describe("linePath", () => {
    it("breaks the line at a gap", () => {
        const points = projectPoints(x, y, 5, xScale, yScale);
        expect(linePath(points, 5)).toBe("M0,200L100,150M300,50L400,0");
    });

    it("rounds to 0.1 px and returns nothing for no points", () => {
        const points = new Float32Array([0.123, 1.987, 10.04, 2.07]);
        expect(linePath(points, 2)).toBe("M0.1,2L10,2.1");
        expect(linePath(new Float32Array(), 0)).toBe("");
    });
});

describe("areaPath", () => {
    it("closes one shape per run down to the baseline", () => {
        const points = projectPoints(x, y, 5, xScale, yScale);
        expect(areaPath(points, 5, 200)).toBe(
            "M0,200L0,200L100,150L100,200ZM300,200L300,50L400,0L400,200Z",
        );
    });
});

describe("inlineRange (RTL mirroring)", () => {
    it("reverses the inline axis right to left, so x mirrors", () => {
        expect(inlineRange(0, 400, "ltr")).toEqual([0, 400]);
        expect(inlineRange(0, 400, "rtl")).toEqual([400, 0]);
        const rtlScale = createLinearScale({
            domain: [0, 4],
            range: inlineRange(0, 400, "rtl"),
        });
        const ltr = projectPoints(x, y, 5, xScale, yScale);
        const rtl = projectPoints(x, y, 5, rtlScale, yScale);
        for (let i = 0; i < 5; i++) {
            expect(rtl[i * 2]).toBe(400 - (ltr[i * 2] as number));
            expect(rtl[i * 2 + 1]).toEqual(ltr[i * 2 + 1]);
        }
    });
});

describe("barRects", () => {
    const band = createBandScale({ domain: ["a", "b"], range: [0, 200] });
    const value = createLinearScale({ domain: [-10, 30], range: [400, 0] });
    const series = [
        { seriesId: "s1", values: [10, 20] },
        { seriesId: "s2", values: [5, -10] },
    ];

    it("lays grouped bars side by side in the band", () => {
        const rects = barRects({ band, value, series, mode: "grouped" });
        expect(rects).toEqual([
            {
                seriesId: "s1",
                index: 0,
                value: 10,
                x: 0,
                y: 200,
                width: 50,
                height: 100,
            },
            {
                seriesId: "s2",
                index: 0,
                value: 5,
                x: 50,
                y: 250,
                width: 50,
                height: 50,
            },
            {
                seriesId: "s1",
                index: 1,
                value: 20,
                x: 100,
                y: 100,
                width: 50,
                height: 200,
            },
            {
                seriesId: "s2",
                index: 1,
                value: -10,
                x: 150,
                y: 300,
                width: 50,
                height: 100,
            },
        ]);
    });

    it("stacks positive values up and negative values down from zero", () => {
        const rects = barRects({ band, value, series, mode: "stacked" });
        const a = rects.filter((rect) => rect.index === 0);
        // s1 0→10, s2 10→15
        expect(a.map((rect) => [rect.y, rect.height])).toEqual([
            [200, 100],
            [150, 50],
        ]);
        const b = rects.filter((rect) => rect.index === 1);
        // s1 0→20 up; s2 0→-10 down
        expect(b.map((rect) => [rect.y, rect.height])).toEqual([
            [100, 200],
            [300, 100],
        ]);
        expect(b.every((rect) => rect.width === 100)).toBe(true);
    });

    it("draws no bar for NaN", () => {
        const rects = barRects({
            band,
            value,
            series: [{ seriesId: "s", values: [Number.NaN, 1] }],
            mode: "grouped",
        });
        expect(rects.map((rect) => rect.index)).toEqual([1]);
    });
});
