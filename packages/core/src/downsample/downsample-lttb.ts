// Largest-Triangle-Three-Buckets (Steinarsson, 2013), written from the paper: keeps the first and
// last points, and from each bucket between them the point forming the largest triangle with the
// point kept before it and the average of the next bucket. Visually close with fewer points than
// min-max, but it does not promise to keep every extreme, and `NaN` gaps are skipped (a line
// drawn from its output does not break).
import type { SeriesData } from "../data/series-data.ts";
import type { Downsampled, DownsampleOptions } from "./downsampled.ts";
import { visibleRange } from "./visible-range.ts";

/** The visible range of a sorted series reduced to `buckets` points (at least 3) by LTTB. */
export function downsampleLttb(
    data: SeriesData,
    options: DownsampleOptions,
): Downsampled {
    const { x, y } = data;
    const [start, end] = visibleRange(x, options.from, options.to);
    const count = end - start;
    const threshold = Math.max(3, Math.floor(options.buckets));
    if (count <= threshold) {
        return {
            x: x.slice(start, end),
            y: y.slice(start, end),
            length: count,
            start,
            end,
        };
    }

    const outX = new Float64Array(threshold);
    const outY = new Float64Array(threshold);
    outX[0] = x[start] as number;
    outY[0] = y[start] as number;
    let length = 1;
    let kept = start;
    const every = (count - 2) / (threshold - 2);

    for (let bucket = 0; bucket < threshold - 2; bucket++) {
        // the average of the next bucket (the last point for the last bucket)
        const nextStart = start + 1 + Math.floor((bucket + 1) * every);
        const nextEnd = Math.min(
            end,
            start + 1 + Math.floor((bucket + 2) * every),
        );
        let averageX = 0;
        let averageY = 0;
        let averaged = 0;
        for (let i = nextStart; i < nextEnd; i++) {
            const value = y[i] as number;
            if (!Number.isNaN(value)) {
                averageX += x[i] as number;
                averageY += value;
                averaged++;
            }
        }
        if (averaged === 0) {
            averageX = x[end - 1] as number;
            averageY = y[end - 1] as number;
        } else {
            averageX /= averaged;
            averageY /= averaged;
        }

        const from = start + 1 + Math.floor(bucket * every);
        const to = start + 1 + Math.floor((bucket + 1) * every);
        const keptX = x[kept] as number;
        const keptY = y[kept] as number;
        let best = from;
        let bestArea = -1;
        for (let i = from; i < to; i++) {
            const area = Math.abs(
                (keptX - averageX) * ((y[i] as number) - keptY) -
                    (keptX - (x[i] as number)) * (averageY - keptY),
            );
            if (area > bestArea) {
                bestArea = area;
                best = i;
            }
        }
        outX[length] = x[best] as number;
        outY[length] = y[best] as number;
        length++;
        kept = best;
    }

    outX[length] = x[end - 1] as number;
    outY[length] = y[end - 1] as number;
    length++;
    return {
        x: outX.subarray(0, length),
        y: outY.subarray(0, length),
        length,
        start,
        end,
    };
}
