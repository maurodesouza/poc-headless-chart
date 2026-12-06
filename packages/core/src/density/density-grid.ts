// Level of detail for dense scatter points: the points aggregated per device pixel, so what is
// painted is bounded by the plot's pixels, not by the data. Each cell is the first device pixel of
// a point's square (snapped as `rasterSquares` snaps it) and keeps how many points start there and
// the last series (in drawing order) that has one. Opaque squares drawn series after series leave
// each pixel the colour of the last series covering it, so stamping every occupied cell once with
// its last series paints exactly the same pixels as stamping every point (tested). The points
// themselves are untouched: hit-testing and the keyboard keep using the real points.

/** One series' projected points (CSS pixels, interleaved; `NaN`: a gap). */
export interface DensitySeries {
    readonly points: Float32Array;
    readonly length: number;
}

export interface DensityGrid {
    /** cells across and down: the region's device pixels plus a square's overhang */
    readonly width: number;
    readonly height: number;
    /** a square's side in device pixels, across and down */
    readonly side: number;
    readonly sideY: number;
    /** per cell: 1 + the index of the last series with a point there, 0 for none */
    readonly top: Uint8Array;
    /** per cell: how many points start there */
    readonly count: Uint32Array;
    /** cells with at least one point */
    readonly occupied: number;
}

/** The region of the canvas the grid covers, in device pixels. */
export interface DensityRegion {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

/**
 * Aggregates square points of `size` CSS pixels (at most 255 series) into a grid of the region's
 * device pixels. `reuse` (a grid of the same size) is cleared and filled instead of allocating.
 */
export function densityGrid(
    region: DensityRegion,
    series: readonly DensitySeries[],
    scaleX: number,
    scaleY: number,
    size: number,
    reuse?: DensityGrid,
): DensityGrid {
    const side = Math.max(1, Math.round(size * scaleX));
    const sideY = Math.max(1, Math.round(size * scaleY));
    const width = region.width + side - 1;
    const height = region.height + sideY - 1;
    const fits =
        reuse !== undefined &&
        reuse.width === width &&
        reuse.height === height &&
        reuse.side === side &&
        reuse.sideY === sideY;
    const top = fits ? reuse.top : new Uint8Array(width * height);
    const count = fits ? reuse.count : new Uint32Array(width * height);
    if (fits) {
        top.fill(0);
        count.fill(0);
    }
    // a cell's x is the square's first device pixel plus the overhang (side - 1)
    const offsetX = region.x + side / 2 - 0.5 - (side - 1);
    const offsetY = region.y + sideY / 2 - 0.5 - (sideY - 1);
    let occupied = 0;
    const last = Math.min(series.length, 255);
    for (let s = 0; s < last; s++) {
        const { points, length } = series[s] as DensitySeries;
        const level = s + 1;
        for (let i = 0; i < length; i++) {
            const cx = Math.floor((points[i * 2] as number) * scaleX - offsetX);
            const cy = Math.floor(
                (points[i * 2 + 1] as number) * scaleY - offsetY,
            );
            // a gap (NaN) fails every comparison: skipped
            if (!(cx >= 0 && cy >= 0 && cx < width && cy < height)) continue;
            const cell = cy * width + cx;
            const seen = count[cell] as number;
            if (seen === 0) occupied++;
            count[cell] = seen + 1;
            top[cell] = level;
        }
    }
    return { width, height, side, sideY, top, count, occupied };
}
