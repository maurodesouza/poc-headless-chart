import { describe, expect, it } from "vitest";
import {
    circleMask,
    parseCanvasColor,
    type RasterRegion,
    rasterMask,
    rasterSquares,
} from "../../src/canvas/raster-points.ts";

function region(width: number, height: number, x = 0, y = 0): RasterRegion {
    return {
        x,
        y,
        width,
        height,
        pixels: new Uint8ClampedArray(width * height * 4),
    };
}

const pixel = (target: RasterRegion, x: number, y: number) => [
    ...target.pixels.slice(
        (y * target.width + x) * 4,
        (y * target.width + x) * 4 + 4,
    ),
];

describe("parseCanvasColor", () => {
    it("parses the forms a 2D context normalizes colours to", () => {
        expect(parseCanvasColor("#2563eb")).toEqual([37, 99, 235, 1]);
        expect(parseCanvasColor("#ff000080")?.[3]).toBeCloseTo(128 / 255);
        expect(parseCanvasColor("rgba(1, 2, 3, 0.5)")).toEqual([1, 2, 3, 0.5]);
        expect(parseCanvasColor("rgb(1, 2, 3)")).toEqual([1, 2, 3, 1]);
        expect(parseCanvasColor("oklch(0.6 0.1 250)")).toBeUndefined();
        expect(parseCanvasColor({})).toBeUndefined();
    });
});

describe("rasterSquares", () => {
    it("writes an opaque square of whole device pixels around each point", () => {
        const target = region(10, 10);
        rasterSquares(
            target,
            new Float32Array([5, 5]),
            1,
            1,
            1,
            2,
            [255, 0, 0, 1],
            1,
        );
        expect(pixel(target, 4, 4)).toEqual([255, 0, 0, 255]);
        expect(pixel(target, 5, 5)).toEqual([255, 0, 0, 255]);
        expect(pixel(target, 6, 5)).toEqual([0, 0, 0, 0]);
        expect(pixel(target, 3, 4)).toEqual([0, 0, 0, 0]);
    });

    it("scales the centre and the side by the store's scale, from the region's origin", () => {
        const target = region(20, 20, 10, 10);
        // CSS (10, 10) at scale 2 is device (20, 20): (10, 10) in a region at (10, 10)
        rasterSquares(
            target,
            new Float32Array([10, 10]),
            1,
            2,
            2,
            1,
            [0, 0, 255, 1],
            1,
        );
        expect(pixel(target, 9, 9)).toEqual([0, 0, 255, 255]);
        expect(pixel(target, 10, 10)).toEqual([0, 0, 255, 255]);
        expect(pixel(target, 11, 11)).toEqual([0, 0, 0, 0]);
    });

    it("clips to the region and skips gaps", () => {
        const target = region(4, 4);
        rasterSquares(
            target,
            new Float32Array([0, 0, Number.NaN, 2, 100, 100]),
            3,
            1,
            1,
            2,
            [0, 255, 0, 1],
            1,
        );
        expect(pixel(target, 0, 0)).toEqual([0, 255, 0, 255]);
        expect(target.pixels.filter((value) => value > 0).length).toBe(2);
    });

    it("blends a translucent colour over what is there (source-over)", () => {
        const target = region(2, 2);
        rasterSquares(
            target,
            new Float32Array([1, 1]),
            1,
            1,
            1,
            2,
            [255, 0, 0, 1],
            1,
        );
        rasterSquares(
            target,
            new Float32Array([1, 1]),
            1,
            1,
            1,
            2,
            [0, 0, 255, 1],
            0.5,
        );
        const [r, g, b, a] = pixel(target, 0, 0);
        expect(a).toBe(255);
        expect(r).toBeCloseTo(128, -1);
        expect(g).toBe(0);
        expect(b).toBeCloseTo(128, -1);
        const empty = region(2, 2);
        rasterSquares(
            empty,
            new Float32Array([1, 1]),
            1,
            1,
            1,
            2,
            [0, 0, 255, 1],
            0.5,
        );
        expect(pixel(empty, 0, 0)).toEqual([0, 0, 255, 128]);
    });
});

describe("circleMask and rasterMask", () => {
    it("covers a disc: full in the middle, partial at the rim, symmetric", () => {
        const mask = circleMask(6);
        expect(mask.side).toBe(6);
        const at = (x: number, y: number) => mask.coverage[y * 6 + x] as number;
        expect(at(2, 2)).toBe(1);
        expect(at(0, 0)).toBeLessThan(0.2);
        expect(at(0, 2)).toBeGreaterThan(0);
        expect(at(0, 2)).toBeLessThan(1);
        expect(at(5, 3)).toBe(at(0, 2));
        expect(circleMask(6)).toBe(mask);
    });

    it("stamps opaque cover as words and blends the rim", () => {
        const target = region(10, 10);
        rasterMask(
            target,
            new Float32Array([5, 5, Number.NaN, 1]),
            2,
            1,
            1,
            circleMask(4),
            [0, 0, 255, 1],
            1,
        );
        expect(pixel(target, 4, 4)).toEqual([0, 0, 255, 255]);
        const rim = pixel(target, 3, 3);
        expect(rim[3]).toBeGreaterThan(0);
        expect(rim[3]).toBeLessThan(255);
        expect(pixel(target, 0, 0)).toEqual([0, 0, 0, 0]);
    });
});
