/** Anything that maps a value to a pixel: a linear or a time scale. */
export interface PixelMap {
    map(value: number): number;
}

/**
 * The pixel positions of `length` points, interleaved (`[x0, y0, x1, y1, ...]`) in a
 * `Float32Array`: the canvas renderer's input, and the SVG path's. A `NaN` y stays `NaN` (a gap).
 */
export function projectPoints(
    x: Float64Array,
    y: Float64Array,
    length: number,
    xScale: PixelMap,
    yScale: PixelMap,
    out?: Float32Array,
): Float32Array {
    const points =
        out && out.length >= length * 2 ? out : new Float32Array(length * 2);
    for (let i = 0; i < length; i++) {
        points[i * 2] = xScale.map(x[i] as number);
        points[i * 2 + 1] = yScale.map(y[i] as number);
    }
    return points;
}
