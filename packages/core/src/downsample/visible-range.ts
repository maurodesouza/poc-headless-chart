/** The first index whose x is ≥ `value` (binary search on a sorted array). */
export function lowerBound(
    x: Float64Array,
    value: number,
    end = x.length,
): number {
    let low = 0;
    let high = end;
    while (low < high) {
        const middle = (low + high) >>> 1;
        if ((x[middle] as number) < value) {
            low = middle + 1;
        } else {
            high = middle;
        }
    }
    return low;
}

/**
 * The index range `[start, end)` of the points to draw for the x-range `[from, to]` of a sorted
 * series: the points inside, plus one on each side, so a line reaches the plot's edges.
 */
export function visibleRange(
    x: Float64Array,
    from: number,
    to: number,
): readonly [number, number] {
    const length = x.length;
    if (length === 0) {
        return [0, 0];
    }
    const first = lowerBound(x, from);
    // the first index whose x is > `to`
    let last = lowerBound(x, to);
    while (last < length && (x[last] as number) <= to) {
        last++;
    }
    return [Math.max(0, first - 1), Math.min(length, last + 1)];
}
