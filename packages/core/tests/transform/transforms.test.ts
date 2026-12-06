import { describe, expect, it } from "vitest";
import { binValues } from "../../src/transform/bin-values.ts";
import { downsampleOhlc } from "../../src/transform/downsample-ohlc.ts";
import { estimateDensity } from "../../src/transform/estimate-density.ts";
import {
    quantileSorted,
    summarizeQuartiles,
} from "../../src/transform/summarize-quartiles.ts";

describe("binValues", () => {
    it("counts values into nice bins covering them; the last bin holds its end", () => {
        const bins = binValues([0.5, 1.2, 1.7, 3, 9.99, 10], { count: 5 });
        expect(Array.from(bins.x)).toEqual([0, 2, 4, 6, 8]);
        expect(Array.from(bins.fields.x1)).toEqual([2, 4, 6, 8, 10]);
        expect(Array.from(bins.y)).toEqual([3, 1, 0, 0, 2]);
        expect(bins.skipped).toBe(0);
    });

    it("skips missing values and those outside a given domain; explicit thresholds", () => {
        const bins = binValues([1, Number.NaN, 5, 50], {
            domain: [0, 10],
            count: 2,
        });
        expect(Array.from(bins.x)).toEqual([0, 5]);
        expect(Array.from(bins.y)).toEqual([1, 1]);
        expect(bins.skipped).toBe(2);
        const custom = binValues([1, 2, 3, 7], {
            domain: [0, 8],
            thresholds: [2, 6],
        });
        expect(Array.from(custom.x)).toEqual([0, 2, 6]);
        expect(Array.from(custom.y)).toEqual([1, 2, 1]);
    });

    it("uses Sturges' rule by default and handles one repeated value", () => {
        const many = binValues(
            Float64Array.from({ length: 1000 }, (_, i) => i),
        );
        expect(many.x.length).toBeGreaterThanOrEqual(8);
        expect(Array.from(many.y).reduce((a, b) => a + b, 0)).toBe(1000);
        const same = binValues([3, 3, 3]);
        expect(Array.from(same.y).reduce((a, b) => a + b, 0)).toBe(3);
    });
});

describe("summarizeQuartiles", () => {
    it("interpolates quartiles (R-7) and finds Tukey whiskers and outliers", () => {
        expect(quantileSorted([1, 2, 3, 4], 0.25)).toBeCloseTo(1.75);
        const values = [1, 2, 3, 4, 5, 6, 7, 8, 9, 100];
        const summary = summarizeQuartiles(values);
        expect(summary).toMatchObject({
            count: 10,
            min: 1,
            max: 100,
            median: 5.5,
        });
        expect(summary?.q1).toBeCloseTo(3.25);
        expect(summary?.q3).toBeCloseTo(7.75);
        expect(summary?.outliers).toEqual([9]);
        expect(summary?.high).toBe(9);
        expect(summary?.low).toBe(1);
        expect([4, 5]).toContain(summary?.medianIndex);
        expect(summarizeQuartiles([Number.NaN])).toBeUndefined();
    });
});

describe("estimateDensity", () => {
    it("integrates to about one and peaks at the mode", () => {
        const values = Float64Array.from(
            { length: 400 },
            (_, i) => Math.sin(i) * 0.5 + (i % 2 ? 0 : 0.1),
        );
        const curve = estimateDensity(values, { points: 200 });
        let area = 0;
        for (let i = 1; i < curve.at.length; i++) {
            area +=
                (((curve.density[i] as number) +
                    (curve.density[i - 1] as number)) /
                    2) *
                ((curve.at[i] as number) - (curve.at[i - 1] as number));
        }
        expect(area).toBeGreaterThan(0.95);
        expect(area).toBeLessThan(1.05);
        const normalish = estimateDensity([0, 0.1, -0.1, 0.05, -0.05, 2], {
            points: 101,
            domain: [-1, 3],
        });
        const top = normalish.density.indexOf(normalish.peak);
        expect(Math.abs((normalish.at[top] as number) - 0)).toBeLessThan(0.2);
        expect(estimateDensity([]).at.length).toBe(0);
    });
});

describe("downsampleOhlc", () => {
    const series = (n: number) => {
        const x = Float64Array.from({ length: n }, (_, i) => i);
        const open = Float64Array.from(x, (i) => 100 + Math.sin(i / 50) * 10);
        const close = Float64Array.from(
            x,
            (i) => 100 + Math.sin((i + 1) / 50) * 10,
        );
        const high = Float64Array.from(
            x,
            (i) =>
                Math.max(open[i] as number, close[i] as number) + 1 + (i % 7),
        );
        const low = Float64Array.from(
            x,
            (i) =>
                Math.min(open[i] as number, close[i] as number) - 1 - (i % 5),
        );
        const volume = Float64Array.from(x, (i) => 1 + (i % 3));
        return { x, y: close, fields: { open, high, low, volume } };
    };

    it("returns the bars as they are when they fit", () => {
        const data = series(10);
        const bars = downsampleOhlc(data, { from: 2, to: 5, buckets: 100 });
        expect(bars.length).toBe(4);
        expect(Array.from(bars.index)).toEqual([2, 3, 4, 5]);
        expect(bars.high[0]).toBe(data.fields.high[2]);
    });

    it("keeps the envelope: per column the first open, max high, min low, last close, summed volume", () => {
        const data = series(100_000);
        const bars = downsampleOhlc(data, {
            from: 0,
            to: 99_999,
            buckets: 700,
        });
        expect(bars.length).toBe(700);
        let high = Number.NEGATIVE_INFINITY;
        let low = Number.POSITIVE_INFINITY;
        let volume = 0;
        let rows = 0;
        for (let b = 0; b < bars.length; b++) {
            high = Math.max(high, bars.high[b] as number);
            low = Math.min(low, bars.low[b] as number);
            volume += bars.volume[b] as number;
            rows += bars.count[b] as number;
        }
        expect(high).toBe(Math.max(...data.fields.high));
        expect(low).toBe(Math.min(...data.fields.low));
        expect(volume).toBe(data.fields.volume.reduce((a, b) => a + b, 0));
        expect(rows).toBe(100_000);
        // a column's open is its first bar's, its close its last bar's
        const b = 10;
        const first = bars.index[b] as number;
        const last = first + (bars.count[b] as number) - 1;
        expect(bars.open[b]).toBe(data.fields.open[first]);
        expect(bars.close[b]).toBe(data.y[last]);
        // the block index gives the same as a full scan
        let scanHigh = Number.NEGATIVE_INFINITY;
        for (let i = first; i <= last; i++)
            scanHigh = Math.max(scanHigh, data.fields.high[i] as number);
        expect(bars.high[b]).toBe(scanHigh);
    });
});

describe("binValues at the edges", () => {
    it("thresholds and no finite value: one empty bin, finite edges", () => {
        const bins = binValues([Number.NaN], { thresholds: [1, 2] });
        expect(Array.from(bins.x).every(Number.isFinite)).toBe(true);
        expect(Array.from(bins.fields.x1).every(Number.isFinite)).toBe(true);
        expect(Array.from(bins.y)).toEqual([0]);
    });

    it("one huge constant value: one bin holding it, finite edges", () => {
        const bins = binValues([1e20, 1e20]);
        expect(bins.x).toHaveLength(1);
        expect(Number.isFinite(bins.fields.x1[0])).toBe(true);
        expect(bins.y[0]).toBe(2);
    });
});
