// A density pyramid over a chart's scatter series (Epic E, #28; the "known fix" of cause C in
// docs/reports/performance.md): the data space cut into 2^k × 2^k cells at every level k up to a
// finest one, each cell holding how many points fall in it and the last series (in drawing order)
// that has one. Built once per data, a step at a time in idle time. A gesture frame is then drawn
// from the cells, not the points: it costs about the plot's pixels whatever the volume, and lands
// within a cell of the exact frame (at most a point's side in device pixels at the level chosen,
// until a zoom passes the finest level). The exact frame is still painted from the points, when
// the gesture rests.
import type { DensityGrid, DensityRegion } from "./density-grid.ts";

/** The finest level: 2048 × 2048 cells (16 MB of counts, 4 MB of series). */
export const PYRAMID_LEVELS = 11;

/** One level: `side × side` cells, row-major from the data's minimum. */
export interface PyramidLevel {
    readonly side: number;
    /** points per cell */
    readonly count: Uint32Array;
    /** per cell: 1 + the index of the last series with a point there, 0 for none */
    readonly top: Uint8Array;
}

export interface DensityPyramid {
    readonly minX: number;
    readonly minY: number;
    readonly spanX: number;
    readonly spanY: number;
    /** level k has 2^k cells a side: `levels[0]` one cell, the last the finest */
    readonly levels: readonly PyramidLevel[];
}

/** One series' values, in drawing order. */
export interface PyramidSeries {
    readonly x: Float64Array;
    readonly y: Float64Array;
    readonly length: number;
}

export interface PyramidBuilder {
    /** builds until `stop()` (checked every few thousand points); true when built */
    prepare(stop: () => boolean): boolean;
    /** the pyramid, once built */
    readonly pyramid: DensityPyramid | undefined;
}

const STEP = 1 << 16;

/**
 * A pyramid over the series (at most 255) in the box `[minX, maxX] × [minY, maxY]` (the series'
 * extents), built a step at a time. Points outside the box or not finite are left out.
 */
export function createPyramidBuilder(
    series: readonly PyramidSeries[],
    box: {
        readonly minX: number;
        readonly maxX: number;
        readonly minY: number;
        readonly maxY: number;
    },
    finest = PYRAMID_LEVELS,
): PyramidBuilder {
    const side = 1 << finest;
    const spanX = box.maxX - box.minX || 1;
    const spanY = box.maxY - box.minY || 1;
    const count = new Uint32Array(side * side);
    const top = new Uint8Array(side * side);
    let current = 0;
    let cursor = 0;
    let levels: PyramidLevel[] | undefined;
    let pyramid: DensityPyramid | undefined;
    const last = Math.min(series.length, 255);

    const prepare = (stop: () => boolean): boolean => {
        if (pyramid) return true;
        // the finest level, from the points
        while (current < last) {
            const { x, y, length } = series[current] as PyramidSeries;
            const level = current + 1;
            while (cursor < length) {
                const end = Math.min(length, cursor + STEP);
                for (let i = cursor; i < end; i++) {
                    const fx = ((x[i] as number) - box.minX) / spanX;
                    const fy = ((y[i] as number) - box.minY) / spanY;
                    // outside the box, or not finite: every comparison fails
                    if (!(fx >= 0 && fx <= 1 && fy >= 0 && fy <= 1)) continue;
                    const column = Math.min(side - 1, Math.floor(fx * side));
                    const row = Math.min(side - 1, Math.floor(fy * side));
                    const cell = row * side + column;
                    count[cell] = (count[cell] as number) + 1;
                    top[cell] = level;
                }
                cursor = end;
                if (stop()) return false;
            }
            current += 1;
            cursor = 0;
        }
        // the coarser levels: each cell the sum of its four, its series the last of theirs
        levels ??= [{ side, count, top }];
        while ((levels[0] as PyramidLevel).side > 1) {
            const fine = levels[0] as PyramidLevel;
            const half = fine.side / 2;
            const coarse: PyramidLevel = {
                side: half,
                count: new Uint32Array(half * half),
                top: new Uint8Array(half * half),
            };
            for (let row = 0; row < half; row++) {
                for (let column = 0; column < half; column++) {
                    const a = 2 * row * fine.side + 2 * column;
                    const b = a + fine.side;
                    const cell = row * half + column;
                    coarse.count[cell] =
                        (fine.count[a] as number) +
                        (fine.count[a + 1] as number) +
                        (fine.count[b] as number) +
                        (fine.count[b + 1] as number);
                    coarse.top[cell] = Math.max(
                        fine.top[a] as number,
                        fine.top[a + 1] as number,
                        fine.top[b] as number,
                        fine.top[b + 1] as number,
                    );
                }
            }
            levels.unshift(coarse);
            if (coarse.side > 1 && stop()) return false;
        }
        pyramid = {
            minX: box.minX,
            minY: box.minY,
            spanX,
            spanY,
            levels,
        };
        return true;
    };

    return {
        prepare,
        get pyramid() {
            return pyramid;
        },
    };
}

/** An axis' map from data value to CSS pixel: `p0 + (value - d0) × a`. */
export interface PyramidAxis {
    readonly d0: number;
    readonly a: number;
    readonly p0: number;
}

/**
 * Fills a density grid of the region (the shape `rasterDensity` stamps: squares of `size` CSS
 * pixels at each occupied cell) from the pyramid's coarsest level whose cells are within a
 * point's side in device pixels: such a cell lands at its centre's pixel, a coarser one (a zoom
 * past the finest level) covers the pixels it spans. The cost is the cells in view, not the points.
 */
export function pyramidGrid(
    pyramid: DensityPyramid,
    region: DensityRegion,
    x: PyramidAxis,
    y: PyramidAxis,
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
    const offsetX = region.x + side / 2 - 0.5 - (side - 1);
    const offsetY = region.y + sideY / 2 - 0.5 - (sideY - 1);
    // device pixels per data unit, and the coarsest level whose cells are within a point's side
    // (a cell drawn at its centre then lands inside the stamp of any of its points)
    const pxX = Math.abs(x.a * scaleX);
    const pxY = Math.abs(y.a * scaleY);
    const finest = pyramid.levels.length - 1;
    const needed = Math.max(
        Math.ceil(Math.log2(Math.max(1, (pyramid.spanX * pxX) / side))),
        Math.ceil(Math.log2(Math.max(1, (pyramid.spanY * pxY) / sideY))),
    );
    const k = Math.min(finest, Math.max(0, needed));
    const level = pyramid.levels[k] as PyramidLevel;
    const cells = level.side;
    const cellX = pyramid.spanX / cells;
    const cellY = pyramid.spanY / cells;
    // device x of a data value (the grid's cell coordinate before the floor)
    const gx = (value: number) =>
        (x.p0 + (value - x.d0) * x.a) * scaleX - offsetX;
    const gy = (value: number) =>
        (y.p0 + (value - y.d0) * y.a) * scaleY - offsetY;
    // the cells in view: the region's data range, clamped to the pyramid
    const columnOf = (gridX: number) => {
        const value = x.d0 + ((gridX + offsetX) / scaleX - x.p0) / x.a;
        return Math.floor((value - pyramid.minX) / cellX);
    };
    const rowOf = (gridY: number) => {
        const value = y.d0 + ((gridY + offsetY) / scaleY - y.p0) / y.a;
        return Math.floor((value - pyramid.minY) / cellY);
    };
    const c0 = Math.max(0, Math.min(columnOf(0), columnOf(width)) - 1);
    const c1 = Math.min(cells - 1, Math.max(columnOf(0), columnOf(width)) + 1);
    const r0 = Math.max(0, Math.min(rowOf(0), rowOf(height)) - 1);
    const r1 = Math.min(cells - 1, Math.max(rowOf(0), rowOf(height)) + 1);
    const coarse = cellX * pxX > side || cellY * pxY > sideY;
    let occupied = 0;
    for (let row = r0; row <= r1; row++) {
        const fromY = pyramid.minY + row * cellY;
        for (let column = c0; column <= c1; column++) {
            const cell = row * cells + column;
            const value = level.top[cell] as number;
            if (value === 0) continue;
            const fromX = pyramid.minX + column * cellX;
            let ax: number;
            let bx: number;
            let ay: number;
            let by: number;
            if (coarse) {
                // the device pixels the cell spans
                const u0 = gx(fromX);
                const u1 = gx(fromX + cellX);
                const v0 = gy(fromY);
                const v1 = gy(fromY + cellY);
                ax = Math.floor(Math.min(u0, u1));
                bx = Math.max(ax, Math.ceil(Math.max(u0, u1)) - 1);
                ay = Math.floor(Math.min(v0, v1));
                by = Math.max(ay, Math.ceil(Math.max(v0, v1)) - 1);
            } else {
                ax = bx = Math.floor(gx(fromX + cellX / 2));
                ay = by = Math.floor(gy(fromY + cellY / 2));
            }
            ax = Math.max(0, ax);
            ay = Math.max(0, ay);
            bx = Math.min(width - 1, bx);
            by = Math.min(height - 1, by);
            for (let cy = ay; cy <= by; cy++) {
                for (let cx = ax; cx <= bx; cx++) {
                    const at = cy * width + cx;
                    const seen = count[at] as number;
                    if (seen === 0) occupied++;
                    count[at] = seen + (level.count[cell] as number);
                    if ((top[at] as number) < value) top[at] = value;
                }
            }
        }
    }
    return { width, height, side, sideY, top, count, occupied };
}
