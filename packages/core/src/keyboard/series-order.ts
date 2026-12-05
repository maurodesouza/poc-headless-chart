// A series' points in x order, for keyboard navigation: a sorted series is its own order; an
// unsorted one (a scatter) gets a permutation sorted by x, built once per stored series on first
// use, so "next point" moves right on screen, not to the next index of the data.
import type { StoredSeries } from "../data/create-chart-data.ts";

export interface SeriesOrder {
    readonly length: number;
    /** the data index of the point at a rank (its place in x order) */
    indexAt(rank: number): number;
    /** the rank of a data index */
    rankOf(index: number): number;
    /** the first rank whose x is ≥ `value` (`length` when none) */
    rankAtX(value: number): number;
    /** the first rank whose x is > `value` (`length` when none) */
    rankAfterX(value: number): number;
}

const orders = new WeakMap<StoredSeries, SeriesOrder>();

/** The first rank whose x is ≥ `value` (or > `value` when `after`): a binary search. */
function lowerRank(
    length: number,
    xAt: (rank: number) => number,
    value: number,
    after = false,
): number {
    let low = 0;
    let high = length;
    while (low < high) {
        const middle = (low + high) >>> 1;
        const x = xAt(middle);
        if (x < value || (after && x === value)) low = middle + 1;
        else high = middle;
    }
    return low;
}

/** The x order of a stored series. */
export function seriesOrder(stored: StoredSeries): SeriesOrder {
    let order = orders.get(stored);
    if (order) return order;
    const { x, length } = stored;
    if (stored.sorted) {
        order = {
            length,
            indexAt: (rank) => rank,
            rankOf: (index) => index,
            rankAtX: (value) =>
                lowerRank(length, (rank) => x[rank] as number, value),
            rankAfterX: (value) =>
                lowerRank(length, (rank) => x[rank] as number, value, true),
        };
    } else {
        const byX = new Uint32Array(length);
        for (let i = 0; i < length; i++) byX[i] = i;
        byX.sort((a, b) => (x[a] as number) - (x[b] as number) || a - b);
        const ranks = new Uint32Array(length);
        for (let rank = 0; rank < length; rank++) {
            ranks[byX[rank] as number] = rank;
        }
        order = {
            length,
            indexAt: (rank) => byX[rank] as number,
            rankOf: (index) => ranks[index] as number,
            rankAtX: (value) =>
                lowerRank(
                    length,
                    (rank) => x[byX[rank] as number] as number,
                    value,
                ),
            rankAfterX: (value) =>
                lowerRank(
                    length,
                    (rank) => x[byX[rank] as number] as number,
                    value,
                    true,
                ),
        };
    }
    orders.set(stored, order);
    return order;
}
