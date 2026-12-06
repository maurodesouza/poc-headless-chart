import { describe, expect, it } from "vitest";
import { densityGrid } from "../../src/density/density-grid.ts";
import {
    createPyramidBuilder,
    type DensityPyramid,
    pyramidGrid,
} from "../../src/density/density-pyramid.ts";
import { createLinearScale } from "../../src/scale/create-linear-scale.ts";

/** A seeded generator, so a failure replays. */
function seeded(seed: number) {
    let state = seed;
    return () => {
        state = (state * 16807) % 2147483647;
        return state / 2147483647;
    };
}

function cloud(points: number, centre: number, next: () => number) {
    const x = new Float64Array(points).map(
        () => centre + (next() + next() + next() - 1.5) * 30,
    );
    const y = new Float64Array(points).map(
        () => 50 + (next() + next() + next() - 1.5) * 30,
    );
    return { x, y, length: points };
}

/** Every cloud stays within centre ± 45: the box of the data. */
const BOX = { minX: -10, maxX: 110, minY: 0, maxY: 100 };

function built(series: ReturnType<typeof cloud>[], finest = 8) {
    const builder = createPyramidBuilder(series, BOX, finest);
    builder.prepare(() => false);
    return builder.pyramid as DensityPyramid;
}

describe("the density pyramid", () => {
    it("keeps every point's count at every level, each cell the sum of its four", () => {
        const next = seeded(7);
        const a = cloud(20_000, 40, next);
        const b = cloud(20_000, 60, next);
        // a point outside the box and one not finite are left out
        a.x[0] = 500;
        expect(
            Math.min(...a.y, ...b.y.filter(Number.isFinite)),
        ).toBeGreaterThan(0);
        b.y[1] = Number.NaN;
        const pyramid = built([a, b]);
        expect(pyramid.levels.map((level) => level.side)).toEqual([
            1, 2, 4, 8, 16, 32, 64, 128, 256,
        ]);
        for (const level of pyramid.levels) {
            let total = 0;
            for (const count of level.count) total += count;
            expect(total).toBe(40_000 - 2);
        }
        for (let k = 0; k + 1 < pyramid.levels.length; k++) {
            const coarse = pyramid.levels[k];
            const fine = pyramid.levels[k + 1];
            if (!coarse || !fine) throw new Error("no level");
            for (let row = 0; row < coarse.side; row++) {
                for (let column = 0; column < coarse.side; column++) {
                    const a0 = 2 * row * fine.side + 2 * column;
                    const children = [
                        a0,
                        a0 + 1,
                        a0 + fine.side,
                        a0 + fine.side + 1,
                    ];
                    const cell = row * coarse.side + column;
                    expect(coarse.count[cell]).toBe(
                        children.reduce(
                            (sum, child) => sum + (fine.count[child] as number),
                            0,
                        ),
                    );
                    // the last series (in drawing order) wins a cell, as on the canvas
                    expect(coarse.top[cell]).toBe(
                        Math.max(
                            ...children.map(
                                (child) => fine.top[child] as number,
                            ),
                        ),
                    );
                }
            }
        }
    });

    it("builds in steps to the same pyramid", () => {
        const next = seeded(3);
        const series = [cloud(150_000, 40, next), cloud(150_000, 60, next)];
        const stepped = createPyramidBuilder(series, BOX, 8);
        let steps = 0;
        while (!stepped.prepare(() => true)) steps++;
        expect(steps).toBeGreaterThan(3);
        const direct = built(series);
        expect(stepped.pyramid?.levels.length).toBe(direct.levels.length);
        stepped.pyramid?.levels.forEach((level, index) => {
            expect(Buffer.from(level.count.buffer)).toEqual(
                Buffer.from(
                    direct.levels[index]?.count.buffer ?? new ArrayBuffer(0),
                ),
            );
            expect(Buffer.from(level.top)).toEqual(
                Buffer.from(direct.levels[index]?.top ?? []),
            );
        });
    });

    it("draws a frame within a device pixel of the exact one, at the cost of its cells", () => {
        const next = seeded(11);
        const series = [cloud(60_000, 40, next), cloud(60_000, 60, next)];
        const pyramid = built(series, 11);
        const region = { x: 400, y: 150, width: 200, height: 100 };
        for (const [x0, x1] of [
            [0, 100],
            [30, 70],
        ] as const) {
            const xScale = createLinearScale({
                domain: [x0, x1],
                range: [400, 600],
            });
            const yScale = createLinearScale({
                domain: [0, 100],
                range: [250, 150],
            });
            const exact = densityGrid(
                region,
                series.map(({ x, y, length }) => {
                    const points = new Float32Array(length * 2);
                    for (let i = 0; i < length; i++) {
                        points[i * 2] = xScale.map(x[i] as number);
                        points[i * 2 + 1] = yScale.map(y[i] as number);
                    }
                    return { points, length };
                }),
                1,
                1,
                1,
            );
            const fast = pyramidGrid(
                pyramid,
                region,
                { d0: x0, p0: 400, a: 200 / (x1 - x0) },
                { d0: 0, p0: 250, a: -1 },
                1,
                1,
                1,
            );
            if (!fast) throw new Error("no pyramid frame");
            expect(fast.width).toBe(exact.width);
            // every pixel one draws has a drawn pixel of the other within one pixel
            const near = (
                grid: typeof exact,
                cx: number,
                cy: number,
            ): boolean => {
                for (let dy = -1; dy <= 1; dy++) {
                    for (let dx = -1; dx <= 1; dx++) {
                        const x = cx + dx;
                        const y = cy + dy;
                        if (
                            x < 0 ||
                            y < 0 ||
                            x >= grid.width ||
                            y >= grid.height
                        )
                            continue;
                        if ((grid.top[y * grid.width + x] as number) > 0)
                            return true;
                    }
                }
                return false;
            };
            let drawn = 0;
            for (let cy = 0; cy < exact.height; cy++) {
                for (let cx = 0; cx < exact.width; cx++) {
                    const at = cy * exact.width + cx;
                    if ((fast.top[at] as number) > 0) {
                        drawn++;
                        // a cell straddling the plot's edge may land on its last pixel while its
                        // points are past it: the edge is left out
                        const edge =
                            cx === 0 ||
                            cy === 0 ||
                            cx === exact.width - 1 ||
                            cy === exact.height - 1;
                        if (!edge) expect(near(exact, cx, cy)).toBe(true);
                    }
                    if ((exact.top[at] as number) > 0)
                        expect(near(fast, cx, cy)).toBe(true);
                }
            }
            expect(drawn).toBeGreaterThan(1000);
        }
    });

    it("has no frame past its finest level: never a cell larger than a device pixel (Epic F)", () => {
        const next = seeded(5);
        const series = [cloud(20_000, 50, next)];
        const pyramid = built(series, 6);
        const region = { x: 0, y: 0, width: 200, height: 100 };
        // the whole extent over 200 px needs cells of 2^8 a side: past the finest level (2^6)
        expect(
            pyramidGrid(
                pyramid,
                region,
                { d0: pyramid.minX, p0: 0, a: 200 / pyramid.spanX },
                { d0: pyramid.minY, p0: 100, a: -100 / pyramid.spanY },
                1,
                1,
                1,
            ),
        ).toBeUndefined();
        // 64 px for the whole extent: cells of one pixel
        const grid = pyramidGrid(
            pyramid,
            region,
            { d0: pyramid.minX, p0: 0, a: 64 / pyramid.spanX },
            { d0: pyramid.minY, p0: 64, a: -64 / pyramid.spanY },
            1,
            1,
            1,
        );
        expect(grid?.occupied).toBeGreaterThan(0);
    });
});
