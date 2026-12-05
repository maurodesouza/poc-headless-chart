// A uniform grid over a scatter series' data values (not its pixels), for nearest-point
// hit-testing. Built once per stored series (a counting sort into cells: two typed arrays, no
// object per point) and kept while the data holds: a zoom or a pan changes the scales, not the
// grid, so the first hover after a view change costs a query, not a rebuild. The pixel index
// (`createSpatialIndex`) was rebuilt over 300 k projected points on every zoom frame while the
// pointer sat on the plot (docs/reports/performance.md, "Causes").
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
    /** whether the grid was built (it is, on the first query) */
    readonly built: boolean;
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

    const build = (): Grid => {
        let minX = Number.POSITIVE_INFINITY;
        let minY = Number.POSITIVE_INFINITY;
        let maxX = Number.NEGATIVE_INFINITY;
        let maxY = Number.NEGATIVE_INFINITY;
        for (let i = 0; i < length; i++) {
            const vx = x[i] as number;
            const vy = y[i] as number;
            if (!(Number.isFinite(vx) && Number.isFinite(vy))) continue;
            if (vx < minX) minX = vx;
            if (vx > maxX) maxX = vx;
            if (vy < minY) minY = vy;
            if (vy > maxY) maxY = vy;
        }
        if (minX > maxX) minX = minY = maxX = maxY = 0;
        const side = sideOf(length);
        // a cell a little larger than the span / side, so the maximum lands in the last cell
        const cellX = (maxX - minX) / side || 1;
        const cellY = (maxY - minY) / side || 1;
        const columns = side;
        const rows = side;
        const cells = columns * rows;
        const cellOf = new Int32Array(length);
        const counts = new Int32Array(cells + 1);
        for (let i = 0; i < length; i++) {
            const vx = x[i] as number;
            const vy = y[i] as number;
            if (!(Number.isFinite(vx) && Number.isFinite(vy))) {
                cellOf[i] = -1;
                continue;
            }
            const column = Math.min(
                columns - 1,
                Math.floor((vx - minX) / cellX),
            );
            const row = Math.min(rows - 1, Math.floor((vy - minY) / cellY));
            const cell = row * columns + column;
            cellOf[i] = cell;
            counts[cell + 1] = (counts[cell + 1] as number) + 1;
        }
        for (let c = 1; c <= cells; c++) {
            counts[c] = (counts[c] as number) + (counts[c - 1] as number);
        }
        const cellStart = counts.slice();
        const cursor = counts.slice(0, cells);
        const entries = new Int32Array(cellStart[cells] as number);
        for (let i = 0; i < length; i++) {
            const cell = cellOf[i] as number;
            if (cell < 0) continue;
            entries[cursor[cell] as number] = i;
            cursor[cell] = (cursor[cell] as number) + 1;
        }
        return { minX, minY, cellX, cellY, columns, rows, cellStart, entries };
    };

    return {
        get built() {
            return grid !== undefined;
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
            for (let row = fromRow; row <= toRow; row++) {
                for (let column = fromColumn; column <= toColumn; column++) {
                    const cell = row * columns + column;
                    for (
                        let k = cellStart[cell] as number;
                        k < (cellStart[cell + 1] as number);
                        k++
                    ) {
                        const i = entries[k] as number;
                        const dx = xScale.map(x[i] as number) - px;
                        const dy = yScale.map(y[i] as number) - py;
                        const distance = dx * dx + dy * dy;
                        if (
                            distance < bestDistance ||
                            (distance === bestDistance &&
                                (best < 0 || i < best))
                        ) {
                            bestDistance = distance;
                            best = i;
                        }
                    }
                }
            }
            if (best < 0) return undefined;
            return { index: best, distance: Math.sqrt(bestDistance) };
        },
    };
}
