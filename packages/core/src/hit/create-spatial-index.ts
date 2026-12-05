// A uniform grid over points in pixels, for nearest-point hit-testing in 2D (scatter). It is built
// lazily on the first query (a counting sort of the points into cells: two typed arrays, no object
// per point) and answers by scanning the cells in rings around the query until the ring is
// farther than the best hit or the radius. The engine rebuilds it only when the data or the
// scales change.
import type { Hit } from "./hit.ts";

/** One series' projected points, interleaved `[x0, y0, x1, y1, ...]` (pixels). */
export interface IndexedSeries {
    readonly seriesId: string;
    readonly points: Float32Array;
    readonly length: number;
}

export interface SpatialIndex {
    /** the nearest point to `(x, y)` within `radius` pixels, or undefined */
    nearest(x: number, y: number, radius: number): Hit | undefined;
    /** whether the grid was built (it is, on the first query) */
    readonly built: boolean;
}

export interface SpatialIndexOptions {
    /** a cell's side in pixels (default 16) */
    readonly cellSize?: number;
}

interface Grid {
    readonly minX: number;
    readonly minY: number;
    readonly columns: number;
    readonly rows: number;
    /** cell c's entries are `entries[cellStart[c] .. cellStart[c + 1])` */
    readonly cellStart: Int32Array;
    /** global point ids: `offsets[s] + index` */
    readonly entries: Int32Array;
}

/** A spatial index over the points of several series. */
export function createSpatialIndex(
    series: readonly IndexedSeries[],
    options: SpatialIndexOptions = {},
): SpatialIndex {
    const cellSize = options.cellSize ?? 16;
    const offsets = new Int32Array(series.length + 1);
    series.forEach((entry, s) => {
        offsets[s + 1] = (offsets[s] as number) + entry.length;
    });
    const total = offsets[series.length] as number;
    let grid: Grid | undefined;

    const seriesOf = (id: number): number => {
        let low = 0;
        let high = series.length - 1;
        while (low < high) {
            const middle = (low + high + 1) >>> 1;
            if ((offsets[middle] as number) <= id) low = middle;
            else high = middle - 1;
        }
        return low;
    };

    const build = (): Grid => {
        let minX = Number.POSITIVE_INFINITY;
        let minY = Number.POSITIVE_INFINITY;
        let maxX = Number.NEGATIVE_INFINITY;
        let maxY = Number.NEGATIVE_INFINITY;
        for (const entry of series) {
            for (let i = 0; i < entry.length; i++) {
                const px = entry.points[i * 2] as number;
                const py = entry.points[i * 2 + 1] as number;
                if (Number.isNaN(px) || Number.isNaN(py)) continue;
                if (px < minX) minX = px;
                if (px > maxX) maxX = px;
                if (py < minY) minY = py;
                if (py > maxY) maxY = py;
            }
        }
        if (minX > maxX) {
            minX = minY = maxX = maxY = 0;
        }
        const columns = Math.max(1, Math.floor((maxX - minX) / cellSize) + 1);
        const rows = Math.max(1, Math.floor((maxY - minY) / cellSize) + 1);
        const cellOf = new Int32Array(total);
        const counts = new Int32Array(columns * rows + 1);
        series.forEach((entry, s) => {
            const offset = offsets[s] as number;
            for (let i = 0; i < entry.length; i++) {
                const px = entry.points[i * 2] as number;
                const py = entry.points[i * 2 + 1] as number;
                if (Number.isNaN(px) || Number.isNaN(py)) {
                    cellOf[offset + i] = -1;
                    continue;
                }
                const cell =
                    Math.floor((py - minY) / cellSize) * columns +
                    Math.floor((px - minX) / cellSize);
                cellOf[offset + i] = cell;
                counts[cell + 1] = (counts[cell + 1] as number) + 1;
            }
        });
        for (let c = 1; c < counts.length; c++) {
            counts[c] = (counts[c] as number) + (counts[c - 1] as number);
        }
        const cellStart = counts.slice();
        const cursor = counts.slice(0, columns * rows);
        const entries = new Int32Array(cellStart[columns * rows] as number);
        for (let id = 0; id < total; id++) {
            const cell = cellOf[id] as number;
            if (cell < 0) continue;
            entries[cursor[cell] as number] = id;
            cursor[cell] = (cursor[cell] as number) + 1;
        }
        return { minX, minY, columns, rows, cellStart, entries };
    };

    return {
        get built() {
            return grid !== undefined;
        },
        nearest(x, y, radius) {
            if (total === 0) {
                return undefined;
            }
            grid ??= build();
            const { minX, minY, columns, rows, cellStart, entries } = grid;
            const column = Math.floor((x - minX) / cellSize);
            const row = Math.floor((y - minY) / cellSize);
            let bestId = -1;
            let bestDistance = radius * radius;
            const maxRing = Math.ceil(radius / cellSize) + 1;
            for (let ring = 0; ring <= maxRing; ring++) {
                // a ring's nearest possible point is (ring - 1) cells away
                const reach = Math.max(0, ring - 1) * cellSize;
                if (bestId >= 0 && reach * reach > bestDistance) {
                    break;
                }
                for (let r = row - ring; r <= row + ring; r++) {
                    if (r < 0 || r >= rows) continue;
                    const edgeRow = r === row - ring || r === row + ring;
                    for (let c = column - ring; c <= column + ring; c++) {
                        if (c < 0 || c >= columns) continue;
                        if (
                            !edgeRow &&
                            c !== column - ring &&
                            c !== column + ring
                        ) {
                            continue;
                        }
                        const cell = r * columns + c;
                        for (
                            let k = cellStart[cell] as number;
                            k < (cellStart[cell + 1] as number);
                            k++
                        ) {
                            const id = entries[k] as number;
                            const s = seriesOf(id);
                            const entry = series[s] as IndexedSeries;
                            const i = id - (offsets[s] as number);
                            const dx = (entry.points[i * 2] as number) - x;
                            const dy = (entry.points[i * 2 + 1] as number) - y;
                            const distance = dx * dx + dy * dy;
                            if (distance <= bestDistance) {
                                if (
                                    distance < bestDistance ||
                                    bestId < 0 ||
                                    id < bestId
                                ) {
                                    bestDistance = distance;
                                    bestId = id;
                                }
                            }
                        }
                    }
                }
            }
            if (bestId < 0) {
                return undefined;
            }
            const s = seriesOf(bestId);
            return {
                seriesId: (series[s] as IndexedSeries).seriesId,
                index: bestId - (offsets[s] as number),
                distance: Math.sqrt(bestDistance),
            };
        },
    };
}
