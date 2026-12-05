import { clusteredScatter, random } from "@poc/datasets";
import { describe, expect, it } from "vitest";
import { createSpatialIndex } from "../../src/hit/create-spatial-index.ts";
import { nearestByX } from "../../src/hit/nearest-by-x.ts";

describe("nearestByX", () => {
    it("matches a brute-force search on random sorted data", () => {
        const source = random.create(5);
        const x = new Float64Array(5000);
        let at = 0;
        for (let i = 0; i < x.length; i++) {
            at += source.next() * 10;
            x[i] = at;
        }
        for (let q = 0; q < 500; q++) {
            const value = source.next() * (at + 100) - 50;
            let best = 0;
            for (let i = 1; i < x.length; i++) {
                if (
                    Math.abs((x[i] as number) - value) <
                    Math.abs((x[best] as number) - value)
                ) {
                    best = i;
                }
            }
            const found = nearestByX(x, value);
            expect(Math.abs((x[found] as number) - value)).toBe(
                Math.abs((x[best] as number) - value),
            );
        }
    });

    it("skips gaps when y is given, and handles empty series", () => {
        const x = new Float64Array([0, 1, 2, 3, 4]);
        const y = new Float64Array([0, Number.NaN, Number.NaN, Number.NaN, 4]);
        expect(nearestByX(x, 1.2, y)).toBe(0);
        expect(nearestByX(x, 2.8, y)).toBe(4);
        expect(nearestByX(x, 1.2)).toBe(1);
        expect(nearestByX(new Float64Array(), 3)).toBe(-1);
        expect(nearestByX(x, 2, new Float64Array(5).fill(Number.NaN))).toBe(-1);
    });
});

describe("createSpatialIndex", () => {
    const scatter = clusteredScatter({ points: 20_000, clusters: 5, seed: 9 });
    // two series in pixels
    const toPoints = (from: number, to: number) => {
        const points = new Float32Array((to - from) * 2);
        for (let i = from; i < to; i++) {
            points[(i - from) * 2] = (scatter.x[i] as number) * 8;
            points[(i - from) * 2 + 1] = (scatter.y[i] as number) * 6;
        }
        return points;
    };
    const series = [
        { seriesId: "a", points: toPoints(0, 12_000), length: 12_000 },
        { seriesId: "empty", points: new Float32Array(), length: 0 },
        { seriesId: "b", points: toPoints(12_000, 20_000), length: 8000 },
    ];

    it("is built lazily, on the first query", () => {
        const index = createSpatialIndex(series);
        expect(index.built).toBe(false);
        index.nearest(100, 100, 20);
        expect(index.built).toBe(true);
    });

    it("matches a brute-force nearest search on random queries", () => {
        const index = createSpatialIndex(series, { cellSize: 12 });
        const source = random.create(77);
        for (let q = 0; q < 400; q++) {
            const qx = source.next() * 900 - 50;
            const qy = source.next() * 700 - 50;
            const radius = 5 + source.next() * 60;
            let best:
                | { seriesId: string; index: number; distance: number }
                | undefined;
            for (const entry of series) {
                for (let i = 0; i < entry.length; i++) {
                    const distance = Math.hypot(
                        (entry.points[i * 2] as number) - qx,
                        (entry.points[i * 2 + 1] as number) - qy,
                    );
                    if (
                        distance <= radius &&
                        (!best || distance < best.distance)
                    ) {
                        best = { seriesId: entry.seriesId, index: i, distance };
                    }
                }
            }
            const hit = index.nearest(qx, qy, radius);
            if (!best) {
                expect(hit).toBeUndefined();
            } else {
                expect(hit?.distance).toBeCloseTo(best.distance, 3);
            }
        }
    });

    it("returns nothing for an empty index", () => {
        expect(createSpatialIndex([]).nearest(0, 0, 100)).toBeUndefined();
    });
});
