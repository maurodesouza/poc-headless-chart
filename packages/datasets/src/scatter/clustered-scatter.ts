import { random } from "../random/random.ts";

/** Scatter points with a category each (x is not sorted). */
export interface ScatterData {
    readonly x: Float64Array;
    readonly y: Float64Array;
    readonly category: Uint8Array;
}

export interface ClusteredScatterOptions {
    readonly points: number;
    /** how many clusters, one category each (at most 256) */
    readonly clusters: number;
    readonly seed: number;
}

/** Points around `clusters` random centres in [0, 100]², normally spread; category = cluster. */
export function clusteredScatter(
    options: ClusteredScatterOptions,
): ScatterData {
    const { points, clusters, seed } = options;
    const source = random.create(seed);
    const centres = Array.from({ length: clusters }, () => ({
        x: 10 + source.next() * 80,
        y: 10 + source.next() * 80,
        spread: 2 + source.next() * 6,
    }));
    const x = new Float64Array(points);
    const y = new Float64Array(points);
    const category = new Uint8Array(points);
    for (let i = 0; i < points; i++) {
        const cluster = Math.floor(source.next() * clusters);
        const centre = centres[cluster] ?? { x: 50, y: 50, spread: 5 };
        x[i] = centre.x + source.normal() * centre.spread;
        y[i] = centre.y + source.normal() * centre.spread;
        category[i] = cluster;
    }
    return { x, y, category };
}
