import type { ScatterData } from "./clustered-scatter.ts";

/** One series of a scatter set's points. */
export interface ScatterSeries {
    readonly x: Float64Array;
    readonly y: Float64Array;
}

/** Splits a scatter set into one series per category (0 to `categories - 1`), in order. */
export function scatterSeries(
    set: ScatterData,
    categories: number,
): ScatterSeries[] {
    const counts = new Array<number>(categories).fill(0);
    for (const category of set.category)
        counts[category] = (counts[category] ?? 0) + 1;
    const series = counts.map((count) => ({
        x: new Float64Array(count),
        y: new Float64Array(count),
    }));
    const filled = new Array<number>(categories).fill(0);
    for (let i = 0; i < set.x.length; i++) {
        const category = set.category[i] as number;
        const at = filled[category] as number;
        const target = series[category] as ScatterSeries;
        target.x[at] = set.x[i] as number;
        target.y[at] = set.y[i] as number;
        filled[category] = at + 1;
    }
    return series;
}
