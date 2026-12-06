// A uniform grid over a scatter series' data values (not its pixels), for nearest-point
// hit-testing. Built once per stored series (a counting sort into cells: two typed arrays, no
// object per point) and kept while the data holds: a zoom or a pan changes the scales, not the
// grid, so the first hover after a view change costs a query, not a rebuild. The pixel index
// (`createSpatialIndex`) was rebuilt over 300 k projected points on every zoom frame while the
// pointer sat on the plot (docs/reports/performance.md, "Causes"). At 10 M points the build is a
// few hundred milliseconds, so it can also run in steps (`prepare`), in the page's idle time after
// the first frame (Epic E, decision 57): the chart answers "not ready" until it is built.
//
// The same cells answer range queries (Epic F, #32): the points of a data box are the entries of
// its rows' runs of cells, so a canvas gesture step reads only the points in view. Once the grid is
// built, `prepareSample` puts each cell's points in sample order (highest `sampleLevelOf` first),
// so a uniform sample of any box is the head of each of its cells: no per-point memory added.
import type { Hit } from "./hit.ts";

/**
 * A point's sample level, fixed by its index: a 32-bit hash's leading zeros, so half the points
 * have level 0, a quarter level 1, and the points of level `k` or more are a uniform sample of
 * about one in 2^k of any set of points, unrelated to their order.
 */
export function sampleLevelOf(index: number): number {
    // a 32-bit integer mix (good avalanche): neighbouring indexes get unrelated levels
    let h = index | 0;
    h ^= h >>> 16;
    h = Math.imul(h, 0x7feb352d);
    h ^= h >>> 15;
    h = Math.imul(h, 0x846ca68b);
    h ^= h >>> 16;
    return Math.min(31, Math.clz32(h));
}

/** A box of the grid's cells (inclusive), from a range query. */
export interface CellBox {
    readonly fromColumn: number;
    readonly toColumn: number;
    readonly fromRow: number;
    readonly toRow: number;
}

/** The grid's cells as typed arrays, for range reads (built grid only). */
export interface ScatterCells {
    readonly columns: number;
    readonly rows: number;
    /** cell c's points are `entries[cellStart[c] .. cellStart[c + 1])`, row-major */
    readonly cellStart: Int32Array;
    /** point indexes, by cell (in sample order once `sampled`) */
    readonly entries: Int32Array;
    /** per cell, the highest sample level of its points (once `sampled`) */
    readonly topLevel: Uint8Array | undefined;
    /** the points of the higher sample levels in level groups (once `sampled`) */
    readonly sample: SampleGroups | undefined;
}

/** From this sample level up, the points are also kept in level groups (`SampleGroups`). */
export const SAMPLE_GROUP_FLOOR = 4;

/**
 * The points of sample level `SAMPLE_GROUP_FLOOR` or more (one in 16), grouped by level and, in a
 * group, by the grid's column, with a copy of their values: a step at a high level reads them in
 * order, a column range at a time, instead of visiting every cell in view and reading values
 * scattered through the series.
 */
export interface SampleGroups {
    /** level j's points are `[start[j], start[j + 1])`, for j from the floor to 31 */
    readonly start: Int32Array;
    /** each point's column in the grid (ascending within a group) */
    readonly column: Uint16Array;
    readonly x: Float64Array;
    readonly y: Float64Array;
}

/** A scale the query reads: value to pixel and back (linear and time scales). */
export interface IndexScale {
    map(value: number): number;
    invert(pixel: number): number;
}

export interface ScatterIndex {
    /**
     * The point nearest `(px, py)` (pixels, through the scales) within `radius` pixels; on a tie,
     * the lower index.
     */
    nearest(
        xScale: IndexScale,
        yScale: IndexScale,
        px: number,
        py: number,
        radius: number,
    ): Omit<Hit, "seriesId"> | undefined;
    /** whether the grid was built (it is, on the first query, or by `prepare`) */
    readonly built: boolean;
    /**
     * Builds the grid a step at a time: works until `stop()` says so (checked every few
     * thousand points) and returns whether the grid is built. A query finishes what is left.
     */
    prepare(stop: () => boolean): boolean;
    /**
     * The cells holding the points of the data box `[x0, x1] × [y0, y1]` (built grid only), or
     * undefined when the box misses the grid. Their points are a superset of the box's.
     */
    cellsIn(
        x0: number,
        x1: number,
        y0: number,
        y1: number,
    ): CellBox | undefined;
    /** how many points the box's cells hold (built grid only) */
    countIn(box: CellBox): number;
    /** the grid's arrays (undefined until built) */
    readonly cells: ScatterCells | undefined;
    /** whether every cell's points are in sample order (`prepareSample`) */
    readonly sampled: boolean;
    /**
     * Puts each cell's points in sample order (by `sampleLevelOf`, highest first, then by index),
     * building the grid first if needed, a step at a time as `prepare`; true when done. The
     * nearest-point answers are unchanged (they never depended on the order in a cell).
     */
    prepareSample(stop: () => boolean): boolean;
}

interface Grid {
    readonly minX: number;
    readonly minY: number;
    readonly cellX: number;
    readonly cellY: number;
    readonly columns: number;
    readonly rows: number;
    /** cell c's points are `entries[cellStart[c] .. cellStart[c + 1])` */
    readonly cellStart: Int32Array;
    readonly entries: Int32Array;
}

/** Points between two checks of a step's budget. */
const STEP = 1 << 16;

/** Cells per side: about four points a cell, at most 1024 × 1024. */
function sideOf(length: number): number {
    return Math.max(1, Math.min(1024, Math.round(Math.sqrt(length / 4))));
}

/** A data-space index over one scatter series' values (`NaN` values are skipped). */
export function createScatterIndex(
    x: Float64Array,
    y: Float64Array,
    length: number,
): ScatterIndex {
    let grid: Grid | undefined;

    // the build's state between steps: the extent pass, the cells pass, the entries pass
    let phase = 0;
    let cursor = 0;
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    let cellX = 1;
    let cellY = 1;
    let side = 1;
    let cellOf: Int32Array | undefined;
    let counts: Int32Array | undefined;
    let cellStart: Int32Array | undefined;
    let fill: Int32Array | undefined;
    let entries: Int32Array | undefined;

    /** Advances the build until `stop()`; true when the grid is built. */
    const prepare = (stop: () => boolean): boolean => {
        if (grid) return true;
        for (;;) {
            if (phase === 0) {
                // the values' extent
                while (cursor < length) {
                    const end = Math.min(length, cursor + STEP);
                    for (let i = cursor; i < end; i++) {
                        const vx = x[i] as number;
                        const vy = y[i] as number;
                        if (!(Number.isFinite(vx) && Number.isFinite(vy)))
                            continue;
                        if (vx < minX) minX = vx;
                        if (vx > maxX) maxX = vx;
                        if (vy < minY) minY = vy;
                        if (vy > maxY) maxY = vy;
                    }
                    cursor = end;
                    if (cursor < length && stop()) return false;
                }
                if (minX > maxX) minX = minY = maxX = maxY = 0;
                side = sideOf(length);
                // a cell a little larger than the span / side, so the maximum lands in the last cell
                cellX = (maxX - minX) / side || 1;
                cellY = (maxY - minY) / side || 1;
                cellOf = new Int32Array(length);
                counts = new Int32Array(side * side + 1);
                phase = 1;
                cursor = 0;
                if (stop()) return false;
            }
            if (phase === 1) {
                // each point's cell, counted
                const cells = cellOf as Int32Array;
                const count = counts as Int32Array;
                while (cursor < length) {
                    const end = Math.min(length, cursor + STEP);
                    for (let i = cursor; i < end; i++) {
                        const vx = x[i] as number;
                        const vy = y[i] as number;
                        if (!(Number.isFinite(vx) && Number.isFinite(vy))) {
                            cells[i] = -1;
                            continue;
                        }
                        const column = Math.min(
                            side - 1,
                            Math.floor((vx - minX) / cellX),
                        );
                        const row = Math.min(
                            side - 1,
                            Math.floor((vy - minY) / cellY),
                        );
                        const cell = row * side + column;
                        cells[i] = cell;
                        count[cell + 1] = (count[cell + 1] as number) + 1;
                    }
                    cursor = end;
                    if (cursor < length && stop()) return false;
                }
                const total = side * side;
                for (let c = 1; c <= total; c++) {
                    count[c] = (count[c] as number) + (count[c - 1] as number);
                }
                cellStart = count;
                fill = count.slice(0, total);
                entries = new Int32Array(count[total] as number);
                counts = undefined;
                phase = 2;
                cursor = 0;
                if (stop()) return false;
            }
            // each cell's points, in index order
            const cells = cellOf as Int32Array;
            const at = fill as Int32Array;
            const out = entries as Int32Array;
            while (cursor < length) {
                const end = Math.min(length, cursor + STEP);
                for (let i = cursor; i < end; i++) {
                    const cell = cells[i] as number;
                    if (cell < 0) continue;
                    out[at[cell] as number] = i;
                    at[cell] = (at[cell] as number) + 1;
                }
                cursor = end;
                if (cursor < length && stop()) return false;
            }
            grid = {
                minX,
                minY,
                cellX,
                cellY,
                columns: side,
                rows: side,
                cellStart: cellStart as Int32Array,
                entries: out,
            };
            cellOf = undefined;
            fill = undefined;
            return true;
        }
    };

    const build = (): Grid => {
        prepare(() => false);
        return grid as Grid;
    };

    // the sample order's state between steps: the phase (sort, count, fill), the next cell, and
    // its result per cell
    let samplePhase = 0;
    let sampleCell = 0;
    let topLevel: Uint8Array | undefined;
    let groupStart: Int32Array | undefined;
    let groupFill: Int32Array | undefined;
    let groups: SampleGroups | undefined;
    let sampled = false;
    let levels = new Uint8Array(64);
    let scratch = new Int32Array(64);
    const bucket = new Int32Array(33);

    /** Sorts one cell's entries by level, highest first, keeping the index order within a level. */
    const sortCell = (out: Int32Array, from: number, to: number): number => {
        const n = to - from;
        if (n === 0) return 0;
        if (n === 1) return sampleLevelOf(out[from] as number);
        if (levels.length < n) {
            levels = new Uint8Array(n);
            scratch = new Int32Array(n);
        }
        let top = 0;
        for (let k = 0; k < n; k++) {
            const level = sampleLevelOf(out[from + k] as number);
            levels[k] = level;
            if (level > top) top = level;
        }
        if (n <= 24) {
            // insertion sort: stable, and cheapest for the few points of most cells
            for (let k = 1; k < n; k++) {
                const entry = out[from + k] as number;
                const level = levels[k] as number;
                let j = k - 1;
                while (j >= 0 && (levels[j] as number) < level) {
                    out[from + j + 1] = out[from + j] as number;
                    levels[j + 1] = levels[j] as number;
                    j--;
                }
                out[from + j + 1] = entry;
                levels[j + 1] = level;
            }
            return top;
        }
        // counting sort by level, highest first (stable)
        bucket.fill(0);
        for (let k = 0; k < n; k++) {
            const level = levels[k] as number;
            bucket[31 - level + 1] = (bucket[31 - level + 1] as number) + 1;
        }
        for (let b = 1; b < 33; b++) {
            bucket[b] = (bucket[b] as number) + (bucket[b - 1] as number);
        }
        for (let k = 0; k < n; k++) {
            const slot = 31 - (levels[k] as number);
            scratch[bucket[slot] as number] = out[from + k] as number;
            bucket[slot] = (bucket[slot] as number) + 1;
        }
        out.set(scratch.subarray(0, n), from);
        return top;
    };

    const prepareSample = (stop: () => boolean): boolean => {
        if (sampled) return true;
        if (!prepare(stop)) return false;
        const { cellStart, entries: out, columns, rows } = grid as Grid;
        const total = columns * rows;
        topLevel ??= new Uint8Array(total);
        const tops = topLevel;
        if (samplePhase === 0) {
            // each cell in sample order
            while (sampleCell < total) {
                const end = Math.min(total, sampleCell + 4096);
                for (let cell = sampleCell; cell < end; cell++) {
                    tops[cell] = sortCell(
                        out,
                        cellStart[cell] as number,
                        cellStart[cell + 1] as number,
                    );
                }
                sampleCell = end;
                if (sampleCell < total && stop()) return false;
            }
            samplePhase = 1;
            sampleCell = 0;
            groupStart = new Int32Array(34);
            if (stop()) return false;
        }
        const starts = groupStart as Int32Array;
        if (samplePhase === 1) {
            // the size of each level group: the heads of the cells
            while (sampleCell < total) {
                const end = Math.min(total, sampleCell + 4096);
                for (let cell = sampleCell; cell < end; cell++) {
                    if ((tops[cell] as number) < SAMPLE_GROUP_FLOOR) continue;
                    const last = cellStart[cell + 1] as number;
                    for (let k = cellStart[cell] as number; k < last; k++) {
                        const level = sampleLevelOf(out[k] as number);
                        if (level < SAMPLE_GROUP_FLOOR) break;
                        starts[level + 1] = (starts[level + 1] as number) + 1;
                    }
                }
                sampleCell = end;
                if (sampleCell < total && stop()) return false;
            }
            for (let j = 1; j < 34; j++) {
                starts[j] = (starts[j] as number) + (starts[j - 1] as number);
            }
            const size = starts[33] as number;
            groups = {
                start: starts,
                column: new Uint16Array(size),
                x: new Float64Array(size),
                y: new Float64Array(size),
            };
            groupFill = starts.slice(0, 33);
            samplePhase = 2;
            sampleCell = 0;
            if (stop()) return false;
        }
        // the groups filled column by column, so each group is in column order
        const into = groups as SampleGroups;
        const at = groupFill as Int32Array;
        while (sampleCell < total) {
            const end = Math.min(total, sampleCell + 4096);
            for (let next = sampleCell; next < end; next++) {
                const column = Math.floor(next / rows);
                const cell = (next - column * rows) * columns + column;
                if ((tops[cell] as number) < SAMPLE_GROUP_FLOOR) continue;
                const last = cellStart[cell + 1] as number;
                for (let k = cellStart[cell] as number; k < last; k++) {
                    const i = out[k] as number;
                    const level = sampleLevelOf(i);
                    if (level < SAMPLE_GROUP_FLOOR) break;
                    const slot = at[level] as number;
                    into.column[slot] = column;
                    into.x[slot] = x[i] as number;
                    into.y[slot] = y[i] as number;
                    at[level] = slot + 1;
                }
            }
            sampleCell = end;
            if (sampleCell < total && stop()) return false;
        }
        groupFill = undefined;
        sampled = true;
        return true;
    };

    return {
        get built() {
            return grid !== undefined;
        },
        prepare,
        get sampled() {
            return sampled;
        },
        prepareSample,
        get cells(): ScatterCells | undefined {
            if (!grid) return undefined;
            return {
                columns: grid.columns,
                rows: grid.rows,
                cellStart: grid.cellStart,
                entries: grid.entries,
                topLevel: sampled ? topLevel : undefined,
                sample: sampled ? groups : undefined,
            };
        },
        cellsIn(x0, x1, y0, y1) {
            if (!grid || length === 0) return undefined;
            const { minX, minY, cellX, cellY, columns, rows } = grid;
            const lowX = Math.min(x0, x1);
            const highX = Math.max(x0, x1);
            const lowY = Math.min(y0, y1);
            const highY = Math.max(y0, y1);
            // NaN bounds fail every comparison: no box
            if (
                !(highX >= minX && highY >= minY) ||
                !(lowX <= minX + cellX * columns && lowY <= minY + cellY * rows)
            ) {
                return undefined;
            }
            const column = (value: number) =>
                Math.max(
                    0,
                    Math.min(columns - 1, Math.floor((value - minX) / cellX)),
                );
            const row = (value: number) =>
                Math.max(
                    0,
                    Math.min(rows - 1, Math.floor((value - minY) / cellY)),
                );
            return {
                fromColumn: column(lowX),
                toColumn: column(highX),
                fromRow: row(lowY),
                toRow: row(highY),
            };
        },
        countIn(box) {
            if (!grid) return 0;
            const { cellStart, columns } = grid;
            let total = 0;
            // a row's run of cells is one stretch of the entries
            for (let r = box.fromRow; r <= box.toRow; r++) {
                total +=
                    (cellStart[r * columns + box.toColumn + 1] as number) -
                    (cellStart[r * columns + box.fromColumn] as number);
            }
            return total;
        },
        nearest(xScale, yScale, px, py, radius) {
            if (length === 0) return undefined;
            grid ??= build();
            const { minX, minY, cellX, cellY, columns, rows, cellStart } = grid;
            const { entries } = grid;
            // the radius' box in data values (a scale may run either way)
            const x0 = xScale.invert(px - radius);
            const x1 = xScale.invert(px + radius);
            const y0 = yScale.invert(py - radius);
            const y1 = yScale.invert(py + radius);
            const clampColumn = (value: number) =>
                Math.max(
                    0,
                    Math.min(columns - 1, Math.floor((value - minX) / cellX)),
                );
            const clampRow = (value: number) =>
                Math.max(
                    0,
                    Math.min(rows - 1, Math.floor((value - minY) / cellY)),
                );
            const fromColumn = clampColumn(Math.min(x0, x1));
            const toColumn = clampColumn(Math.max(x0, x1));
            const fromRow = clampRow(Math.min(y0, y1));
            const toRow = clampRow(Math.max(y0, y1));
            if (
                Math.max(x0, x1) < minX ||
                Math.max(y0, y1) < minY ||
                Math.min(x0, x1) > minX + cellX * columns ||
                Math.min(y0, y1) > minY + cellY * rows
            ) {
                return undefined;
            }
            let best = -1;
            let bestDistance = radius * radius;
            const visit = (column: number, row: number) => {
                const cell = row * columns + column;
                const end = cellStart[cell + 1] as number;
                for (let k = cellStart[cell] as number; k < end; k++) {
                    const i = entries[k] as number;
                    const dx = xScale.map(x[i] as number) - px;
                    const dy = yScale.map(y[i] as number) - py;
                    const distance = dx * dx + dy * dy;
                    if (
                        distance < bestDistance ||
                        (distance === bestDistance && (best < 0 || i < best))
                    ) {
                        bestDistance = distance;
                        best = i;
                    }
                }
            };
            // a cell's size in pixels, when the scales are straight lines (the same everywhere)
            const cellPixels = (
                scale: { map(value: number): number },
                from: number,
                cell: number,
                cells: number,
            ) => {
                const one = Math.abs(scale.map(from + cell) - scale.map(from));
                const all = Math.abs(
                    scale.map(from + cell * cells) - scale.map(from),
                );
                return Math.abs(all / cells - one) <= one * 1e-6
                    ? one
                    : undefined;
            };
            const cellWidth = cellPixels(xScale, minX, cellX, columns);
            const cellHeight = cellPixels(yScale, minY, cellY, rows);
            if (cellWidth === undefined || cellHeight === undefined) {
                // a curved scale: every cell of the radius' box
                for (let row = fromRow; row <= toRow; row++) {
                    for (
                        let column = fromColumn;
                        column <= toColumn;
                        column++
                    ) {
                        visit(column, row);
                    }
                }
            } else {
                // outward from the pointer's cell, ring by ring (Epic E, cause B): a point in ring
                // r is at least r - 1 cells away, so the search stops once that is past the best
                const step = Math.min(cellWidth, cellHeight);
                const atColumn = Math.max(
                    fromColumn,
                    Math.min(toColumn, clampColumn(xScale.invert(px))),
                );
                const atRow = Math.max(
                    fromRow,
                    Math.min(toRow, clampRow(yScale.invert(py))),
                );
                const rings = Math.max(
                    atColumn - fromColumn,
                    toColumn - atColumn,
                    atRow - fromRow,
                    toRow - atRow,
                );
                for (let ring = 0; ring <= rings; ring++) {
                    // (a hair under, so a tie within rounding at a cell's edge is still visited)
                    const near = Math.max(0, ring - 1) * step * (1 - 1e-9);
                    if (near * near > bestDistance) break;
                    const top = atRow - ring;
                    const bottom = atRow + ring;
                    const left = atColumn - ring;
                    const right = atColumn + ring;
                    for (let column = left; column <= right; column++) {
                        if (column < fromColumn || column > toColumn) continue;
                        if (top >= fromRow) visit(column, top);
                        if (ring > 0 && bottom <= toRow) visit(column, bottom);
                    }
                    for (let row = top + 1; row < bottom; row++) {
                        if (row < fromRow || row > toRow) continue;
                        if (left >= fromColumn) visit(left, row);
                        if (ring > 0 && right <= toColumn) visit(right, row);
                    }
                }
            }
            if (best < 0) return undefined;
            return { index: best, distance: Math.sqrt(bestDistance) };
        },
    };
}
