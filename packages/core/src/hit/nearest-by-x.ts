import { lowerBound } from "../downsample/visible-range.ts";

/**
 * The index of the point whose x is nearest `value` in a sorted series (binary search), skipping
 * gaps (`NaN` in `y`) when `y` is given; -1 for an empty series or one with only gaps.
 */
export function nearestByX(
    x: Float64Array,
    value: number,
    y?: Float64Array,
): number {
    const length = x.length;
    if (length === 0) {
        return -1;
    }
    const after = Math.min(length - 1, lowerBound(x, value));
    const before = Math.max(0, after - 1);
    let best =
        Math.abs((x[before] as number) - value) <=
        Math.abs((x[after] as number) - value)
            ? before
            : after;
    if (!y || !Number.isNaN(y[best] as number)) {
        return best;
    }
    // a gap: the nearest index on either side with a value
    let left = best - 1;
    let right = best + 1;
    best = -1;
    while (left >= 0 || right < length) {
        const leftOk = left >= 0 && !Number.isNaN(y[left] as number);
        const rightOk = right < length && !Number.isNaN(y[right] as number);
        if (leftOk && rightOk) {
            return Math.abs((x[left] as number) - value) <=
                Math.abs((x[right] as number) - value)
                ? left
                : right;
        }
        if (leftOk) return left;
        if (rightOk) return right;
        left--;
        right++;
    }
    return best;
}
