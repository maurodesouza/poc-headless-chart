// A block index for min-max decimation: for every block of `BLOCK` consecutive points, the index of
// its lowest and highest value. A wide range then reads one entry per whole block instead of every
// point (1 M points at full range: about 16 k entries plus the bucket edges, instead of 1 M), with
// the same result as the full scan. Built once per stored series (O(n)), on its first wide range.
import type { SeriesData } from "../data/series-data.ts";

/** Points per block. */
export const MIN_MAX_BLOCK = 64;

export interface MinMaxIndex {
    readonly block: number;
    /** per block: the index of its lowest y (the first on a tie) */
    readonly low: Int32Array;
    /** per block: the index of its highest y (the first on a tie) */
    readonly high: Int32Array;
}

/**
 * The block index of a series, or undefined when its y has a gap (`NaN`): the decimation then
 * scans every point, as gaps must break the line.
 */
export function createMinMaxIndex(data: SeriesData): MinMaxIndex | undefined {
    const { y } = data;
    const length = y.length;
    const blocks = Math.ceil(length / MIN_MAX_BLOCK);
    const low = new Int32Array(blocks);
    const high = new Int32Array(blocks);
    for (let b = 0; b < blocks; b++) {
        const start = b * MIN_MAX_BLOCK;
        const end = Math.min(length, start + MIN_MAX_BLOCK);
        let min = start;
        let max = start;
        for (let i = start; i < end; i++) {
            const value = y[i] as number;
            if (Number.isNaN(value)) return undefined;
            if (value < (y[min] as number)) min = i;
            if (value > (y[max] as number)) max = i;
        }
        low[b] = min;
        high[b] = max;
    }
    return { block: MIN_MAX_BLOCK, low, high };
}
