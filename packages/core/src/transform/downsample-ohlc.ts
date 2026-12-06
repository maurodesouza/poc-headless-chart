// OHLC aggregation for zoomed-out financial data: the bars in a visible x-range grouped into
// `buckets` equal x-columns, each column one bar (the first open, the highest high, the lowest
// low, the last close, the summed volume). The envelope is kept: no high or low is lost. A block
// index (64 bars a block, built once per series) lets a wide range read whole blocks, like the
// min-max line decimation (decision 12).
import type { SeriesData } from "../data/series-data.ts";
import { visibleRange } from "../downsample/visible-range.ts";

export interface OhlcBars {
    /** each bar's x (its column's first bar's x) */
    readonly x: Float64Array;
    readonly open: Float64Array;
    readonly high: Float64Array;
    readonly low: Float64Array;
    readonly close: Float64Array;
    readonly volume: Float64Array;
    /** each bar's first source row (the point it stands for) */
    readonly index: Int32Array;
    /** source rows per bar (1: not aggregated) */
    readonly count: Int32Array;
    readonly length: number;
}

interface OhlcIndex {
    readonly high: Float64Array;
    readonly low: Float64Array;
    readonly volume: Float64Array;
}

const BLOCK = 64;
const indexes = new WeakMap<object, OhlcIndex>();

function blockIndex(
    data: SeriesData,
    high: Float64Array,
    low: Float64Array,
    volume?: Float64Array,
): OhlcIndex {
    const cached = indexes.get(data);
    if (cached) return cached;
    const n = high.length;
    const blocks = Math.ceil(n / BLOCK);
    const bh = new Float64Array(blocks).fill(Number.NEGATIVE_INFINITY);
    const bl = new Float64Array(blocks).fill(Number.POSITIVE_INFINITY);
    const bv = new Float64Array(blocks);
    for (let i = 0; i < n; i++) {
        const b = (i / BLOCK) | 0;
        const h = high[i] as number;
        const l = low[i] as number;
        if (h > (bh[b] as number)) bh[b] = h;
        if (l < (bl[b] as number)) bl[b] = l;
        if (volume) bv[b] = (bv[b] as number) + (volume[i] as number);
    }
    const index = { high: bh, low: bl, volume: bv };
    indexes.set(data, index);
    return index;
}

/**
 * The bars of `[from, to]` of a series (`y` the close, fields `open`, `high`, `low` and optionally
 * `volume`; x ascending), one per bar when they fit in `buckets`, else aggregated per column.
 */
export function downsampleOhlc(
    data: SeriesData,
    options: {
        readonly from: number;
        readonly to: number;
        readonly buckets: number;
    },
): OhlcBars {
    const { x, y: close } = data;
    const open = data.fields?.open ?? close;
    const high = data.fields?.high ?? close;
    const low = data.fields?.low ?? close;
    const volume = data.fields?.volume;
    let [start, end] = visibleRange(x, options.from, options.to);
    // visibleRange keeps one bar past each edge (for lines): bars draw only what is inside
    while (start < end && (x[start] as number) < options.from) start++;
    while (end > start && (x[end - 1] as number) > options.to) end--;
    const count = end - start;
    const buckets = Math.max(1, Math.floor(options.buckets));
    const size = count <= buckets ? count : buckets;
    const out = {
        x: new Float64Array(size),
        open: new Float64Array(size),
        high: new Float64Array(size),
        low: new Float64Array(size),
        close: new Float64Array(size),
        volume: new Float64Array(size),
        index: new Int32Array(size),
        count: new Int32Array(size),
        length: size,
    };
    if (count <= buckets) {
        for (let k = 0; k < count; k++) {
            const i = start + k;
            out.x[k] = x[i] as number;
            out.open[k] = open[i] as number;
            out.high[k] = high[i] as number;
            out.low[k] = low[i] as number;
            out.close[k] = close[i] as number;
            out.volume[k] = volume ? (volume[i] as number) : 0;
            out.index[k] = i;
            out.count[k] = 1;
        }
        return out;
    }
    const index = blockIndex(data, high, low, volume);
    const span = options.to - options.from;
    let i = start;
    for (let b = 0; b < size; b++) {
        const edge =
            b === size - 1
                ? Number.POSITIVE_INFINITY
                : options.from + (span * (b + 1)) / size;
        const first = i;
        let h = Number.NEGATIVE_INFINITY;
        let l = Number.POSITIVE_INFINITY;
        let v = 0;
        while (i < end && (x[i] as number) < edge) {
            // a whole block inside the column: read its summary
            if (
                i % BLOCK === 0 &&
                i + BLOCK <= end &&
                (x[i + BLOCK - 1] as number) < edge
            ) {
                const block = i / BLOCK;
                if ((index.high[block] as number) > h)
                    h = index.high[block] as number;
                if ((index.low[block] as number) < l)
                    l = index.low[block] as number;
                v += index.volume[block] as number;
                i += BLOCK;
                continue;
            }
            if ((high[i] as number) > h) h = high[i] as number;
            if ((low[i] as number) < l) l = low[i] as number;
            if (volume) v += volume[i] as number;
            i++;
        }
        if (i === first) {
            // an empty column: no bar (marked by a count of 0)
            out.x[b] = Number.NaN;
            out.count[b] = 0;
            out.index[b] = -1;
            continue;
        }
        out.x[b] = x[first] as number;
        out.open[b] = open[first] as number;
        out.close[b] = close[i - 1] as number;
        out.high[b] = h;
        out.low[b] = l;
        out.volume[b] = v;
        out.index[b] = first;
        out.count[b] = i - first;
    }
    return out;
}
