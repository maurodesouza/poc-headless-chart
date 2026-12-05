// Min-max decimation per bucket: the visible x-range is cut into `buckets` equal slices (one per
// pixel column), and each slice keeps its first, lowest, highest and last points, in their order.
// The line drawn through them covers the same pixels as the full line: every extreme is kept.
// Written from the behaviour described by uPlot and the M4 paper (Jugel et al., 2014), read only.
import type { SeriesData } from "../data/series-data.ts";
import type { Downsampled, DownsampleOptions } from "./downsampled.ts";
import { visibleRange } from "./visible-range.ts";

/**
 * The visible range of a sorted series, reduced to at most four points per bucket (`NaN` gaps are
 * kept as one `NaN` point, so a line still breaks). Typed arrays only: no object per point. A
 * range with no more than four points per bucket is copied as it is.
 */
export function downsampleMinMax(
    data: SeriesData,
    options: DownsampleOptions,
): Downsampled {
    const { x, y } = data;
    const { from, to } = options;
    const buckets = Math.max(1, Math.floor(options.buckets));
    const [start, end] = visibleRange(x, from, to);
    const count = end - start;
    if (count <= buckets * 4) {
        return {
            x: x.slice(start, end),
            y: y.slice(start, end),
            length: count,
            start,
            end,
        };
    }

    let capacity = buckets * 4 + 16;
    let outX = new Float64Array(capacity);
    let outY = new Float64Array(capacity);
    let length = 0;
    const push = (index: number) => {
        if (length === capacity) {
            // gaps can add points beyond 4 per bucket: grow (rare)
            capacity *= 2;
            const grownX = new Float64Array(capacity);
            const grownY = new Float64Array(capacity);
            grownX.set(outX);
            grownY.set(outY);
            outX = grownX;
            outY = grownY;
        }
        outX[length] = x[index] as number;
        outY[length] = y[index] as number;
        length++;
    };

    const scale = buckets / (to - from || 1);
    let bucket = -1;
    let first = -1;
    let min = -1;
    let max = -1;
    let last = -1;
    let lastWasGap = false;

    const flush = () => {
        if (bucket < 0) {
            return;
        }
        // the four indexes in order, each once
        const a = first;
        let b = Math.min(min, max);
        let c = Math.max(min, max);
        const d = last;
        if (b === a) b = -1;
        if (c === a || c === b) c = -1;
        push(a);
        if (b > a) push(b);
        if (c > Math.max(a, b)) push(c);
        if (d > Math.max(a, b, c)) push(d);
        bucket = -1;
    };

    for (let i = start; i < end; i++) {
        const value = y[i] as number;
        if (Number.isNaN(value)) {
            // NaN: a gap
            flush();
            if (!lastWasGap) {
                push(i);
                lastWasGap = true;
            }
            continue;
        }
        lastWasGap = false;
        let slot = Math.floor(((x[i] as number) - from) * scale);
        slot = slot < 0 ? 0 : slot >= buckets ? buckets - 1 : slot;
        if (slot !== bucket) {
            flush();
            bucket = slot;
            first = min = max = last = i;
            continue;
        }
        last = i;
        if (value < (y[min] as number)) min = i;
        if (value > (y[max] as number)) max = i;
    }
    flush();

    return {
        x: outX.subarray(0, length),
        y: outY.subarray(0, length),
        length,
        start,
        end,
    };
}
