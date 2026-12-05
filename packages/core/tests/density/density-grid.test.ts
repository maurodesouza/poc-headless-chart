import { describe, expect, it } from "vitest";
import {
    type RasterRegion,
    type Rgba,
    rasterDensity,
    rasterSquares,
} from "../../src/canvas/raster-points.ts";
import { densityGrid } from "../../src/density/density-grid.ts";

function seeded(seed: number) {
    let state = seed;
    return () => {
        state = (state * 16807) % 2147483647;
        return state / 2147483647;
    };
}

const region = (width: number, height: number, x = 0, y = 0): RasterRegion => ({
    x,
    y,
    width,
    height,
    pixels: new Uint8ClampedArray(width * height * 4),
});

const COLORS: Rgba[] = [
    [255, 0, 0, 1],
    [0, 128, 0, 1],
    [0, 0, 255, 1],
];

describe("densityGrid", () => {
    it("counts the points starting in each device pixel and keeps the last series there", () => {
        const grid = densityGrid(
            { x: 0, y: 0, width: 10, height: 10 },
            [
                { points: new Float32Array([2, 2, 2.2, 2.1, 7, 7]), length: 3 },
                { points: new Float32Array([2, 2, Number.NaN, 1]), length: 2 },
            ],
            1,
            1,
            1,
        );
        expect(grid.side).toBe(1);
        const at = (x: number, y: number) => y * grid.width + x;
        // (2, 2) and (2.2, 2.1) snap to device pixel (1.5 rounds up: floor(2 - 0.5 + 0.5) = 2)
        expect(grid.count[at(2, 2)]).toBe(3);
        expect(grid.top[at(2, 2)]).toBe(2);
        expect(grid.top[at(7, 7)]).toBe(1);
        expect(grid.occupied).toBe(2);
    });

    it("paints exactly the pixels the points stamped one by one paint (opaque squares)", () => {
        const next = seeded(5);
        for (const [scale, size] of [
            [1, 2],
            [2, 2],
            [1.5, 3],
            [1, 1],
        ] as const) {
            const series = COLORS.map(() => {
                const length = 3000;
                const points = new Float32Array(length * 2);
                for (let i = 0; i < length; i++) {
                    // clustered, and some past every edge
                    points[i * 2] = -4 + next() * next() * 60;
                    points[i * 2 + 1] = -4 + next() * 50;
                }
                return { points, length };
            });
            const width = Math.round(50 * scale);
            const height = Math.round(40 * scale);
            const one = region(width, height, 3, 2);
            series.forEach((entry, index) => {
                rasterSquares(
                    one,
                    entry.points,
                    entry.length,
                    scale,
                    scale,
                    size,
                    COLORS[index] as Rgba,
                    1,
                );
            });
            const dense = region(width, height, 3, 2);
            const grid = densityGrid(dense, series, scale, scale, size);
            rasterDensity(dense, grid, COLORS);
            expect(
                Buffer.from(dense.pixels).equals(Buffer.from(one.pixels)),
            ).toBe(true);
            // fewer stamps than points: the cost is bounded by the pixels
            expect(grid.occupied).toBeLessThan(9000);
        }
    });

    it("reuses a grid of the same size", () => {
        const points = { points: new Float32Array([1, 1]), length: 1 };
        const first = densityGrid(
            { x: 0, y: 0, width: 4, height: 4 },
            [points],
            1,
            1,
            1,
        );
        const second = densityGrid(
            { x: 0, y: 0, width: 4, height: 4 },
            [{ points: new Float32Array([3, 3]), length: 1 }],
            1,
            1,
            1,
            first,
        );
        expect(second.top).toBe(first.top);
        expect(second.occupied).toBe(1);
        expect(second.count[1 * 4 + 1]).toBe(0);
    });
});
