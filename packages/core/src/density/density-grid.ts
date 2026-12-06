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

/** A density grid being filled: where its cells sit, and how many are occupied so far. */
export interface DensityAccumulator {
    readonly grid: DensityGrid;
    /** a cell's x is `floor(device x - offsetX)` */
    readonly offsetX: number;
    readonly offsetY: number;
    readonly scaleX: number;
    readonly scaleY: number;
    occupied: number;
}

/**
 * An empty grid of the region's device pixels for squares of `size` CSS pixels. `reuse` (a grid
 * of the same size) is cleared and filled instead of allocating.
 */
export function createDensityAccumulator(
    region: DensityRegion,
    scaleX: number,
    scaleY: number,
    size: number,
    reuse?: DensityGrid,
): DensityAccumulator {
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
    return {
        grid: { width, height, side, sideY, top, count, occupied: 0 },
        // a cell's x is the square's first device pixel plus the overhang (side - 1)
        offsetX: region.x + side / 2 - 0.5 - (side - 1),
        offsetY: region.y + sideY / 2 - 0.5 - (sideY - 1),
        scaleX,
        scaleY,
        occupied: 0,
    };
}

/** Adds one point at CSS pixel `(px, py)` of series `level` (1-based) to the grid. */
function addPoint(
    target: DensityAccumulator,
    px: number,
    py: number,
    level: number,
): void {
    const { grid } = target;
    const cx = Math.floor(px * target.scaleX - target.offsetX);
    const cy = Math.floor(py * target.scaleY - target.offsetY);
    // a gap (NaN) fails every comparison: skipped
    if (!(cx >= 0 && cy >= 0 && cx < grid.width && cy < grid.height)) return;
    const cell = cy * grid.width + cx;
    const seen = grid.count[cell] as number;
    if (seen === 0) target.occupied++;
    grid.count[cell] = seen + 1;
    grid.top[cell] = level;
}

/** Adds projected points (CSS pixels, interleaved) of series `level` (1-based). */
export function addDensityPoints(
    target: DensityAccumulator,
    points: Float32Array,
    length: number,
    level: number,
): void {
    for (let i = 0; i < length; i++) {
        addPoint(
            target,
            points[i * 2] as number,
            points[i * 2 + 1] as number,
            level,
        );
    }
}

/** A value-to-pixel map (a linear or time scale). */
export interface DensityScale {
    map(value: number): number;
}

/**
 * Adds the points `from` to `to` of a series' values, projected through the scales as
 * `projectPoints` projects them (to float32 pixels), so a grid filled a chunk at a time from the
 * values equals one filled from the projected points (tested): the progressive paint's exact
 * frame (Epic E).
 */
export function addDensityValues(
    target: DensityAccumulator,
    x: Float64Array,
    y: Float64Array,
    from: number,
    to: number,
    xScale: DensityScale,
    yScale: DensityScale,
    level: number,
): void {
    for (let i = from; i < to; i++) {
        addPoint(
            target,
            Math.fround(xScale.map(x[i] as number)),
            Math.fround(yScale.map(y[i] as number)),
            level,
        );
    }
}

/** The grid an accumulator filled, with its occupied count. */
export function densityOf(target: DensityAccumulator): DensityGrid {
    return { ...target.grid, occupied: target.occupied };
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
    const target = createDensityAccumulator(
        region,
        scaleX,
        scaleY,
        size,
        reuse,
    );
    const last = Math.min(series.length, 255);
    for (let s = 0; s < last; s++) {
        const { points, length } = series[s] as DensitySeries;
        addDensityPoints(target, points, length, s + 1);
    }
    return densityOf(target);
}
