// Quartiles for a box plot: the median and the quartiles by linear interpolation between order
// statistics (the R-7 / Excel / d3-array `quantile` definition), whiskers at the most extreme
// values within 1.5 IQR of the box (Tukey), and the values beyond them as outliers.

export interface QuartileSummary {
    readonly count: number;
    readonly min: number;
    readonly q1: number;
    readonly median: number;
    readonly q3: number;
    readonly max: number;
    /** the whiskers' ends: the extreme values within `whisker` × IQR of the box */
    readonly low: number;
    readonly high: number;
    /** the indexes (into the input) of the values beyond the whiskers */
    readonly outliers: readonly number[];
    /** the index of the value nearest the median (a box's point for the keyboard) */
    readonly medianIndex: number;
}

/** The `p` quantile (0 to 1) of ascending values. */
export function quantileSorted(sorted: ArrayLike<number>, p: number): number {
    const n = sorted.length;
    if (n === 0) return Number.NaN;
    const h = (n - 1) * Math.min(1, Math.max(0, p));
    const lo = Math.floor(h);
    const a = sorted[lo] as number;
    const b = sorted[Math.min(n - 1, lo + 1)] as number;
    return a + (b - a) * (h - lo);
}

export function summarizeQuartiles(
    values: ArrayLike<number>,
    options: { readonly whisker?: number } = {},
): QuartileSummary | undefined {
    const whisker = options.whisker ?? 1.5;
    const order: number[] = [];
    for (let i = 0; i < values.length; i++)
        if (Number.isFinite(values[i] as number)) order.push(i);
    if (order.length === 0) return undefined;
    order.sort((a, b) => (values[a] as number) - (values[b] as number));
    const sorted = Float64Array.from(order, (i) => values[i] as number);
    const q1 = quantileSorted(sorted, 0.25);
    const median = quantileSorted(sorted, 0.5);
    const q3 = quantileSorted(sorted, 0.75);
    const iqr = q3 - q1;
    const lowFence = q1 - whisker * iqr;
    const highFence = q3 + whisker * iqr;
    let low = median;
    let high = median;
    const outliers: number[] = [];
    let medianIndex = order[0] as number;
    let nearest = Number.POSITIVE_INFINITY;
    for (const index of order) {
        const value = values[index] as number;
        if (value < lowFence || value > highFence) outliers.push(index);
        else {
            if (value < low) low = value;
            if (value > high) high = value;
        }
        const distance = Math.abs(value - median);
        if (distance < nearest) {
            nearest = distance;
            medianIndex = index;
        }
    }
    return Object.freeze({
        count: sorted.length,
        min: sorted[0] as number,
        q1,
        median,
        q3,
        max: sorted[sorted.length - 1] as number,
        low,
        high,
        outliers: Object.freeze(outliers.sort((a, b) => a - b)),
        medianIndex,
    });
}
