// A uniform grid over a scatter series' data values (not its pixels), for nearest-point
// hit-testing. Built once per stored series (a counting sort into cells: two typed arrays, no
// object per point) and kept while the data holds: a zoom or a pan changes the scales, not the
// grid, so the first hover after a view change costs a query, not a rebuild. The pixel index
// (`createSpatialIndex`) was rebuilt over 300 k projected points on every zoom frame while the
// pointer sat on the plot (docs/reports/performance.md, "Causes"). At 10 M points the build is a
// few hundred milliseconds, so it can also run in steps (`prepare`), in the page's idle time after
// the first frame (Epic E, decision 57): the chart answers "not ready" until it is built.
import type { Hit } from "./hit.ts";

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

    return {
        get built() {
            return grid !== undefined;
        },
        prepare,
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
