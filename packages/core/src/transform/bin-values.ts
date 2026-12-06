// Binning for a histogram: values counted into equal bins on "nice" thresholds (multiples of
// 1, 2 or 5 × 10^n), about `count` of them, covering the values. Written from the behaviour of
// d3-array's bin (read only, nothing copied). The result is a series for the data store: `x` the
// bins' starts, `y` their counts, the `x1` field their ends.
import { linearTickStep } from "../tick/linear-ticks.ts";

export interface BinOptions {
    /** about how many bins (default: Sturges' rule, log2(n) + 1) */
    readonly count?: number;
    /** the domain to bin over (default: the values' extent, widened to the step) */
    readonly domain?: readonly [number, number];
    /** explicit thresholds (each bin's start after the first), instead of `count` */
    readonly thresholds?: readonly number[];
}

export interface Bins {
    readonly x: Float64Array;
    readonly y: Float64Array;
    readonly fields: { readonly x1: Float64Array };
    /** values outside the domain, or not finite: not counted */
    readonly skipped: number;
}

export function binValues(
    values: ArrayLike<number>,
    options: BinOptions = {},
): Bins {
    let low = Number.POSITIVE_INFINITY;
    let high = Number.NEGATIVE_INFINITY;
    let finite = 0;
    for (let i = 0; i < values.length; i++) {
        const value = values[i] as number;
        if (!Number.isFinite(value)) continue;
        finite++;
        if (value < low) low = value;
        if (value > high) high = value;
    }
    let edges: number[];
    if (options.thresholds) {
        let [d0, d1] = options.domain ?? [low, high];
        if (!(d0 <= d1)) {
            // no finite value and no domain: one empty bin on [0, 1]
            d0 = 0;
            d1 = 1;
        }
        edges = [d0, ...options.thresholds.filter((t) => t > d0 && t < d1), d1];
    } else {
        const count =
            options.count ?? Math.ceil(Math.log2(Math.max(1, finite)) + 1);
        let [d0, d1] = options.domain ?? [low, high];
        if (!(d0 <= d1)) {
            d0 = 0;
            d1 = 1;
        }
        const step = linearTickStep(d0, d1, count) || 1;
        const start = options.domain ? d0 : Math.floor(d0 / step) * step;
        let end = options.domain ? d1 : Math.ceil(d1 / step) * step;
        if (end === start) end = start + step;
        edges = [];
        if (!(start + step > start) || !(end > start)) {
            // a step lost in a huge value's precision: one bin around it
            const width = Math.max(Math.abs(start), 1) * 1e-9;
            edges.push(start, Math.max(end, start + width));
        } else
            for (let i = 0; ; i++) {
                const edge = options.domain
                    ? start + i * step
                    : Math.round((start + i * step) / step) * step;
                if (edge >= end) {
                    edges.push(end);
                    break;
                }
                edges.push(i === 0 ? start : edge);
            }
    }
    const bins = Math.max(1, edges.length - 1);
    const x = new Float64Array(bins);
    const x1 = new Float64Array(bins);
    const y = new Float64Array(bins);
    for (let b = 0; b < bins; b++) {
        x[b] = edges[b] as number;
        x1[b] = edges[b + 1] as number;
    }
    const first = edges[0] as number;
    const last = edges[edges.length - 1] as number;
    let skipped = 0;
    for (let i = 0; i < values.length; i++) {
        const value = values[i] as number;
        if (!Number.isFinite(value) || value < first || value > last) {
            skipped++;
            continue;
        }
        // the last bin includes its end; binary search over the starts
        let lo = 0;
        let hi = bins - 1;
        while (lo < hi) {
            const mid = (lo + hi + 1) >>> 1;
            if ((x[mid] as number) <= value) lo = mid;
            else hi = mid - 1;
        }
        y[lo] = (y[lo] as number) + 1;
    }
    return { x, y, fields: { x1 }, skipped };
}
