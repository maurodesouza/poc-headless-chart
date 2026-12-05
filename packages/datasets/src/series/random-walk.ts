import { random } from "../random/random.ts";

/** One series: x sorted ascending, y the values (`NaN` is a gap). */
export interface SeriesData {
    readonly x: Float64Array;
    readonly y: Float64Array;
}

export interface RandomWalkOptions {
    /** points per series */
    readonly points: number;
    /** how many series (they share one x array) */
    readonly series: number;
    readonly seed: number;
    /** x of the first point (epoch ms for a time axis); default 2025-01-01T00:00:00Z */
    readonly start?: number;
    /** x distance between points; default one minute */
    readonly step?: number;
}

const DEFAULT_START = Date.UTC(2025, 0, 1);
const MINUTE = 60_000;

/**
 * Random-walk time series: every series shares one x array (a regular step from `start`), and
 * each y walks from its own level with small normal steps, so zooming in always shows detail.
 */
export function randomWalk(options: RandomWalkOptions): SeriesData[] {
    const { points, series, seed } = options;
    const start = options.start ?? DEFAULT_START;
    const step = options.step ?? MINUTE;
    const source = random.create(seed);
    const x = new Float64Array(points);
    for (let i = 0; i < points; i++) {
        x[i] = start + i * step;
    }
    const result: SeriesData[] = [];
    for (let s = 0; s < series; s++) {
        const y = new Float64Array(points);
        let level = 100 + s * 50;
        for (let i = 0; i < points; i++) {
            level += source.normal();
            y[i] = level;
        }
        result.push({ x, y });
    }
    return result;
}
