import { randomWalk } from "@poc/datasets";
import { describe, expect, it } from "vitest";
import type { SeriesData } from "../../src/data/series-data.ts";
import { downsampleLttb } from "../../src/downsample/downsample-lttb.ts";
import { downsampleMinMax } from "../../src/downsample/downsample-min-max.ts";
import { createMinMaxIndex } from "../../src/downsample/min-max-index.ts";
import { visibleRange } from "../../src/downsample/visible-range.ts";

const [walk] = randomWalk({
    points: 200_000,
    series: 1,
    seed: 11,
    start: 0,
    step: 1,
}) as [SeriesData];

function isAscending(x: ArrayLike<number>): boolean {
    for (let i = 1; i < x.length; i++) {
        if ((x[i] as number) < (x[i - 1] as number)) return false;
    }
    return true;
}

describe("visibleRange", () => {
    it("takes the points inside plus one on each side", () => {
        const x = new Float64Array([0, 10, 20, 30, 40, 50]);
        expect(visibleRange(x, 15, 35)).toEqual([1, 5]);
        expect(visibleRange(x, 20, 30)).toEqual([1, 5]);
        expect(visibleRange(x, -100, 100)).toEqual([0, 6]);
        expect(visibleRange(x, 60, 70)).toEqual([5, 6]);
        expect(visibleRange(new Float64Array(), 0, 1)).toEqual([0, 0]);
    });
});

describe("downsampleMinMax", () => {
    it("keeps every bucket's extremes, so the full range's extremes", () => {
        const buckets = 500;
        const result = downsampleMinMax(walk, {
            from: 0,
            to: 199_999,
            buckets,
        });
        let min = Number.POSITIVE_INFINITY;
        let max = Number.NEGATIVE_INFINITY;
        for (const value of walk.y) {
            min = Math.min(min, value);
            max = Math.max(max, value);
        }
        expect(Math.min(...result.y)).toBe(min);
        expect(Math.max(...result.y)).toBe(max);
        // and each bucket's: brute force over the buckets
        const width = 200_000 / buckets;
        for (let b = 0; b < buckets; b += 37) {
            let bucketMin = Number.POSITIVE_INFINITY;
            let bucketMax = Number.NEGATIVE_INFINITY;
            for (
                let i = Math.ceil(b * width);
                i < (b + 1) * width && i < 200_000;
                i++
            ) {
                bucketMin = Math.min(bucketMin, walk.y[i] as number);
                bucketMax = Math.max(bucketMax, walk.y[i] as number);
            }
            const kept = [...result.y].filter((_, i) => {
                const x = result.x[i] as number;
                return x >= b * width && x < (b + 1) * width;
            });
            expect(kept).toContain(bucketMin);
            expect(kept).toContain(bucketMax);
        }
    });

    it("keeps order and at most 4 points per bucket, as typed arrays", () => {
        for (const buckets of [1, 7, 100, 2000]) {
            const result = downsampleMinMax(walk, {
                from: 1000,
                to: 150_000,
                buckets,
            });
            expect(result.x).toBeInstanceOf(Float64Array);
            expect(result.y).toBeInstanceOf(Float64Array);
            expect(result.length).toBe(result.x.length);
            expect(result.length).toBeLessThanOrEqual(4 * buckets);
            expect(isAscending(result.x)).toBe(true);
        }
    });

    it("reads only the visible range, plus one point on each side", () => {
        const result = downsampleMinMax(walk, {
            from: 5000.5,
            to: 9000.5,
            buckets: 100,
        });
        expect(result.start).toBe(5000);
        expect(result.end).toBe(9002);
        expect(result.x[0]).toBe(5000);
        expect(result.x[result.length - 1]).toBe(9001);
    });

    it("copies a range with few points per bucket as it is", () => {
        const result = downsampleMinMax(walk, {
            from: 0,
            to: 99,
            buckets: 2000,
        });
        expect(result.length).toBe(101);
        expect([...result.y]).toEqual([...walk.y.subarray(0, 101)]);
    });

    it("keeps a gap as one NaN point", () => {
        const y = new Float64Array(10_000).map((_, i) => Math.sin(i / 50));
        y.fill(Number.NaN, 4000, 4500);
        const x = new Float64Array(10_000).map((_, i) => i);
        const result = downsampleMinMax(
            { x, y },
            { from: 0, to: 9999, buckets: 100 },
        );
        const gaps = [...result.y].filter((value) => Number.isNaN(value));
        expect(gaps).toHaveLength(1);
        expect(isAscending(result.x)).toBe(true);
    });

    it("downsamples 1 M points into 2 000 buckets as typed arrays only", () => {
        const [big] = randomWalk({ points: 1_000_000, series: 1, seed: 2 }) as [
            SeriesData,
        ];
        const from = big.x[0] as number;
        const to = big.x[999_999] as number;
        const result = downsampleMinMax(big, { from, to, buckets: 2000 });
        expect(result.x).toBeInstanceOf(Float64Array);
        expect(result.y).toBeInstanceOf(Float64Array);
        expect(result.length).toBeLessThanOrEqual(8000);
        expect(result.length).toBeGreaterThan(2000);
    });
});

describe("downsampleMinMax with the block index", () => {
    const walk = randomWalk({
        points: 200_000,
        series: 1,
        seed: 11,
    })[0] as SeriesData;
    const index = createMinMaxIndex(walk);

    it("gives exactly the full scan's points, on any range and bucket count", () => {
        expect(index).toBeDefined();
        const x0 = walk.x[0] as number;
        const x1 = walk.x[walk.x.length - 1] as number;
        const span = x1 - x0;
        for (const [from, to, buckets] of [
            [x0, x1, 1000],
            [x0, x1, 997],
            [x0 + span * 0.1, x0 + span * 0.73, 640],
            [x0 - span, x1 + span, 333],
            [x0 + span * 0.5, x0 + span * 0.5 + 60_000 * 5000, 120],
        ] as const) {
            const options = { from, to, buckets };
            const full = downsampleMinMax(walk, options);
            const indexed = downsampleMinMax(walk, options, index);
            expect(indexed.length).toBe(full.length);
            expect([...indexed.x]).toEqual([...full.x]);
            expect([...indexed.y]).toEqual([...full.y]);
        }
    });

    it("keeps the first index of a tie, as the full scan", () => {
        const x = new Float64Array(10_000).map((_, i) => i);
        const y = new Float64Array(10_000).map((_, i) =>
            i % 7 === 0 ? 5 : i % 3,
        );
        const flat = { x, y };
        const options = { from: 0, to: 9999, buckets: 20 };
        expect([
            ...downsampleMinMax(flat, options, createMinMaxIndex(flat)).x,
        ]).toEqual([...downsampleMinMax(flat, options).x]);
    });

    it("has no index for a series with a gap", () => {
        const y = new Float64Array(1000).fill(1);
        y[500] = Number.NaN;
        expect(
            createMinMaxIndex({ x: new Float64Array(1000), y }),
        ).toBeUndefined();
    });
});

describe("downsampleLttb", () => {
    it("keeps the first and last points, order, and the requested count", () => {
        const result = downsampleLttb(walk, {
            from: 0,
            to: 199_999,
            buckets: 1000,
        });
        expect(result.length).toBe(1000);
        expect(result.x[0]).toBe(0);
        expect(result.x[999]).toBe(199_999);
        expect(isAscending(result.x)).toBe(true);
        expect(result.x).toBeInstanceOf(Float64Array);
    });

    it("keeps a spike in its bucket", () => {
        const x = new Float64Array(1000).map((_, i) => i);
        const y = new Float64Array(1000);
        y[500] = 100;
        const result = downsampleLttb(
            { x, y },
            { from: 0, to: 999, buckets: 50 },
        );
        expect([...result.y]).toContain(100);
    });

    it("may lose an extreme that min-max keeps (the reason min-max is the default)", () => {
        // two spikes in one bucket: LTTB keeps one point per bucket
        const x = new Float64Array(1000).map((_, i) => i);
        const y = new Float64Array(1000);
        y[500] = 100;
        y[503] = -100;
        const lttb = downsampleLttb(
            { x, y },
            { from: 0, to: 999, buckets: 50 },
        );
        const minMax = downsampleMinMax(
            { x, y },
            { from: 0, to: 999, buckets: 50 },
        );
        expect([...minMax.y]).toContain(100);
        expect([...minMax.y]).toContain(-100);
        expect([...lttb.y].includes(100) && [...lttb.y].includes(-100)).toBe(
            false,
        );
    });
});
