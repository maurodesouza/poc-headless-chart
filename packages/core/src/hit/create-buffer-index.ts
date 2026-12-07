// One spatial index over mark buffers (Epic G, #38): a uniform grid over the marks' bounds in the
// layout's own space, so one index serves every view transform (a zoom or a pan never rebuilds
// it). A mark is filed in every cell its bounds cross (a counting sort: two typed arrays, no
// object per mark); a query maps the pixel back into layout units, widens its box by the slop and
// the marks' pixel sizes (a point's radius, a line's width), and measures each candidate's
// distance in pixels with the shapes' own hit test (`marks/mark-hit.ts`), so it answers exactly as
// a hit over the marks themselves: the nearest within the slop, a tie to the mark drawn last.
import { sizeFactor, type ViewTransform } from "../coord/view-transform.ts";
import {
    columnAt,
    type MarkBuffers,
    type MarkRun,
    runOffsets,
} from "../marks/mark-buffers.ts";
import { shapeDistance } from "../marks/mark-hit.ts";
import { shapeAt } from "../marks/materialize-mark.ts";

/** A mark of the buffers: its run and its place in it. */
export interface BufferMarkRef {
    readonly run: MarkRun;
    readonly i: number;
    /** its place in drawing order over every run */
    readonly order: number;
}

export interface BufferIndex {
    /** the mark under a pixel or within `slop` pixels of it, the topmost of the nearest */
    hit(
        x: number,
        y: number,
        transform: ViewTransform,
        slop: number,
    ): BufferMarkRef | null;
    /** the marks whose bounds meet a pixel box, in drawing order */
    inBox(
        left: number,
        top: number,
        right: number,
        bottom: number,
        transform: ViewTransform,
    ): BufferMarkRef[];
    /** a mark by its place in drawing order */
    at(order: number): BufferMarkRef;
    /** whether the grid is built (on the first query, or by `build`) */
    readonly built: boolean;
    /** builds the grid now (the engine calls it in idle time after the first frame) */
    build(): void;
}

export interface BufferIndexOptions {
    /** whether a mark answers a hit (default: every mark) */
    readonly hittable?: (run: MarkRun, i: number) => boolean;
}

interface Grid {
    readonly minX: number;
    readonly minY: number;
    readonly maxX: number;
    readonly maxY: number;
    readonly cellX: number;
    readonly cellY: number;
    readonly columns: number;
    readonly rows: number;
    readonly cellStart: Int32Array;
    readonly entries: Int32Array;
    /** every mark's bounds in layout units, and its pixel pad */
    readonly bounds: Float64Array;
    readonly pad: Float32Array;
    readonly maxPad: number;
    /**
     * each arc's outer radius in layout units (0: not an arc), and the largest: an arc's radius
     * is drawn by the transform's size factor (`sizeFactor`), so under unequal axes it reaches
     * past its bounds along the axis with fewer pixels per unit, and a query widens by that much
     */
    readonly arc: Float64Array;
    readonly maxArc: number;
    /** marks with bounds that are not finite are never hit */
    readonly hittable: Uint8Array;
}

const MAX_SIDE = 1024;

/** A mark's bounds in layout units (without its pixel sizes), and its pad in pixels. */
function boundsOf(run: MarkRun, i: number, out: Float64Array, at: number) {
    const c = columnAt;
    let left: number;
    let top: number;
    let right: number;
    let bottom: number;
    switch (run.kind) {
        case "arc": {
            const r = c(run.outerRadius, i);
            left = c(run.cx, i) - r;
            right = c(run.cx, i) + r;
            top = c(run.cy, i) - r;
            bottom = c(run.cy, i) + r;
            break;
        }
        case "rect": {
            const x = c(run.x, i);
            const y = c(run.y, i);
            const w = c(run.width, i);
            const h = c(run.height, i);
            left = Math.min(x, x + w);
            right = Math.max(x, x + w);
            top = Math.min(y, y + h);
            bottom = Math.max(y, y + h);
            break;
        }
        case "circle":
            left = right = c(run.cx, i);
            top = bottom = c(run.cy, i);
            break;
        case "polygon":
        case "polyline": {
            left = top = Number.POSITIVE_INFINITY;
            right = bottom = Number.NEGATIVE_INFINITY;
            let from: number;
            let to: number;
            if (run.kind === "polygon") {
                from = run.ringStart[run.markStart[i] as number] as number;
                to = run.ringStart[run.markStart[i + 1] as number] as number;
            } else {
                from = run.markStart[i] as number;
                to = run.markStart[i + 1] as number;
            }
            for (let v = from; v < to; v++) {
                const px = run.xs[v] as number;
                const py = run.ys[v] as number;
                if (px < left) left = px;
                if (px > right) right = px;
                if (py < top) top = py;
                if (py > bottom) bottom = py;
            }
            break;
        }
        case "ribbon": {
            const half = c(run.thickness, i) / 2;
            left = Math.min(c(run.x0, i), c(run.x1, i));
            right = Math.max(c(run.x0, i), c(run.x1, i));
            top = Math.min(c(run.y0, i), c(run.y1, i)) - half;
            bottom = Math.max(c(run.y0, i), c(run.y1, i)) + half;
            break;
        }
        case "candle":
        case "box": {
            const x = c(run.x, i);
            const w = c(run.width, i);
            const a = run.kind === "candle" ? c(run.high, i) : c(run.max, i);
            const b = run.kind === "candle" ? c(run.low, i) : c(run.min, i);
            left = Math.min(x, x + w);
            right = Math.max(x, x + w);
            top = Math.min(a, b);
            bottom = Math.max(a, b);
            break;
        }
    }
    out[at] = left;
    out[at + 1] = top;
    out[at + 2] = right;
    out[at + 3] = bottom;
    if (run.kind === "circle") return c(run.r, i);
    if (run.kind === "polyline") return c(run.width, i) / 2;
    return 0;
}

/** An index over mark buffers, built on first use. */
export function createBufferIndex(
    buffers: MarkBuffers,
    options: BufferIndexOptions = {},
): BufferIndex {
    const offsets = runOffsets(buffers);
    const total = buffers.count;
    let grid: Grid | undefined;
    // a stamp per mark, so a mark filed in several cells is measured once per query
    let seen: Uint32Array | undefined;
    let stamp = 0;

    const locate = (order: number): BufferMarkRef => {
        let low = 0;
        let high = buffers.runs.length - 1;
        while (low < high) {
            const mid = (low + high + 1) >> 1;
            if ((offsets[mid] as number) <= order) low = mid;
            else high = mid - 1;
        }
        return {
            run: buffers.runs[low] as MarkRun,
            i: order - (offsets[low] as number),
            order,
        };
    };

    const build = (): Grid => {
        const bounds = new Float64Array(total * 4);
        const pad = new Float32Array(total);
        const hittable = new Uint8Array(total);
        const arc = new Float64Array(total);
        let maxArc = 0;
        let minX = Number.POSITIVE_INFINITY;
        let minY = Number.POSITIVE_INFINITY;
        let maxX = Number.NEGATIVE_INFINITY;
        let maxY = Number.NEGATIVE_INFINITY;
        let maxPad = 0;
        let order = 0;
        for (const run of buffers.runs) {
            if (run.yInPixels) {
                // a pane in pixels along y is drawn, never hit (`MarkRun.yInPixels`)
                order += run.length;
                continue;
            }
            for (let i = 0; i < run.length; i++, order++) {
                const p = boundsOf(run, i, bounds, order * 4);
                pad[order] = p;
                const l = bounds[order * 4] as number;
                const t = bounds[order * 4 + 1] as number;
                const r = bounds[order * 4 + 2] as number;
                const b = bounds[order * 4 + 3] as number;
                if (
                    !Number.isFinite(l + t + r + b + p) ||
                    (options.hittable && !options.hittable(run, i))
                ) {
                    continue;
                }
                hittable[order] = 1;
                if (p > maxPad) maxPad = p;
                if (run.kind === "arc") {
                    const radius = Math.abs(columnAt(run.outerRadius, i));
                    arc[order] = radius;
                    if (radius > maxArc) maxArc = radius;
                }
                if (l < minX) minX = l;
                if (t < minY) minY = t;
                if (r > maxX) maxX = r;
                if (b > maxY) maxY = b;
            }
        }
        if (!(minX <= maxX)) {
            minX = minY = 0;
            maxX = maxY = 1;
        }
        const side = Math.max(
            1,
            Math.min(MAX_SIDE, Math.ceil(Math.sqrt(total / 2))),
        );
        const width = maxX - minX || 1;
        const height = maxY - minY || 1;
        const columns = side;
        const rows = side;
        const cellX = width / columns;
        const cellY = height / rows;
        const columnOf = (x: number) =>
            Math.min(columns - 1, Math.max(0, Math.floor((x - minX) / cellX)));
        const rowOf = (y: number) =>
            Math.min(rows - 1, Math.max(0, Math.floor((y - minY) / cellY)));
        const counts = new Int32Array(columns * rows + 1);
        const cellsOf = (m: number, visit: (cell: number) => void) => {
            const c0 = columnOf(bounds[m * 4] as number);
            const c1 = columnOf(bounds[m * 4 + 2] as number);
            const r0 = rowOf(bounds[m * 4 + 1] as number);
            const r1 = rowOf(bounds[m * 4 + 3] as number);
            for (let row = r0; row <= r1; row++) {
                for (let column = c0; column <= c1; column++) {
                    visit(row * columns + column);
                }
            }
        };
        for (let m = 0; m < total; m++) {
            if (!hittable[m]) continue;
            cellsOf(m, (cell) => {
                counts[cell + 1] = (counts[cell + 1] as number) + 1;
            });
        }
        for (let cell = 0; cell < columns * rows; cell++) {
            counts[cell + 1] =
                (counts[cell + 1] as number) + (counts[cell] as number);
        }
        const cellStart = counts;
        const fill = cellStart.slice(0, columns * rows);
        const entries = new Int32Array(cellStart[columns * rows] as number);
        for (let m = 0; m < total; m++) {
            if (!hittable[m]) continue;
            cellsOf(m, (cell) => {
                const at = fill[cell] as number;
                entries[at] = m;
                fill[cell] = at + 1;
            });
        }
        return {
            minX,
            minY,
            maxX,
            maxY,
            cellX,
            cellY,
            columns,
            rows,
            cellStart,
            entries,
            bounds,
            pad,
            maxPad,
            arc,
            maxArc,
            hittable,
        };
    };

    const ensure = () => {
        grid ??= build();
        return grid;
    };

    /** the marks filed in the cells over a layout box, each once, in no order */
    const candidates = (
        g: Grid,
        left: number,
        top: number,
        right: number,
        bottom: number,
        visit: (mark: number) => void,
    ) => {
        if (!(left <= right) || !(top <= bottom)) return;
        if (right < g.minX || bottom < g.minY) return;
        if (left > g.maxX || top > g.maxY) return;
        // the grid's last row and column hold the bounds' far edge too
        const clampColumn = (value: number) =>
            Math.min(g.columns - 1, Math.max(0, value));
        const clampRow = (value: number) =>
            Math.min(g.rows - 1, Math.max(0, value));
        const c0 = clampColumn(Math.floor((left - g.minX) / g.cellX));
        const c1 = clampColumn(Math.floor((right - g.minX) / g.cellX));
        const r0 = clampRow(Math.floor((top - g.minY) / g.cellY));
        const r1 = clampRow(Math.floor((bottom - g.minY) / g.cellY));
        seen ??= new Uint32Array(total);
        stamp += 1;
        if (stamp === 0xffffffff) {
            seen.fill(0);
            stamp = 1;
        }
        for (let row = r0; row <= r1; row++) {
            for (let column = c0; column <= c1; column++) {
                const cell = row * g.columns + column;
                const end = g.cellStart[cell + 1] as number;
                for (let e = g.cellStart[cell] as number; e < end; e++) {
                    const mark = g.entries[e] as number;
                    if (seen[mark] === stamp) continue;
                    seen[mark] = stamp;
                    visit(mark);
                }
            }
        }
    };

    /** a pixel box in layout units (a reversed or curved map handled by its corners) */
    const layoutBox = (
        transform: ViewTransform,
        left: number,
        top: number,
        right: number,
        bottom: number,
    ): readonly [number, number, number, number] => {
        const xa = transform.x.invert(left);
        const xb = transform.x.invert(right);
        const ya = transform.y.invert(top);
        const yb = transform.y.invert(bottom);
        return [
            Math.min(xa, xb),
            Math.min(ya, yb),
            Math.max(xa, xb),
            Math.max(ya, yb),
        ];
    };

    /** a layout box widened by how far the arcs reach past their bounds under the transform */
    const widen = (
        g: Grid,
        transform: ViewTransform,
        box: readonly [number, number, number, number],
    ): readonly [number, number, number, number] => {
        if (g.maxArc === 0) return box;
        const size = sizeFactor(transform);
        const kx = Math.abs(transform.x.k);
        const ky = Math.abs(transform.y.k);
        const dx = kx > 0 ? g.maxArc * Math.max(0, size / kx - 1) : 0;
        const dy = ky > 0 ? g.maxArc * Math.max(0, size / ky - 1) : 0;
        return [box[0] - dx, box[1] - dy, box[2] + dx, box[3] + dy];
    };

    return {
        get built() {
            return grid !== undefined;
        },
        build() {
            ensure();
        },
        at: locate,
        hit(x, y, transform, slop) {
            if (total === 0) return null;
            const g = ensure();
            // a pixel more: a mark exactly at the slop stays a candidate through the float error
            // of mapping the box back to layout units (the distance below decides)
            const reach = slop + g.maxPad + 1;
            const [l, t, r, b] = widen(
                g,
                transform,
                layoutBox(
                    transform,
                    x - reach,
                    y - reach,
                    x + reach,
                    y + reach,
                ),
            );
            let best = -1;
            let bestDistance = Number.POSITIVE_INFINITY;
            const k = g.bounds;
            candidates(g, l, t, r, b, (mark) => {
                // the distance to the mark's box in pixels, its pad around it, bounds the
                // distance to its shape from below: a mark beyond it is not drawn as a shape
                // (an arc's box under unequal scales is not its drawn one: it is always drawn)
                if (g.arc[mark] === 0) {
                    const p = g.pad[mark] as number;
                    const xa = transform.x.map(k[mark * 4] as number);
                    const xb = transform.x.map(k[mark * 4 + 2] as number);
                    const ya = transform.y.map(k[mark * 4 + 1] as number);
                    const yb = transform.y.map(k[mark * 4 + 3] as number);
                    const dx = Math.max(
                        Math.min(xa, xb) - p - x,
                        0,
                        x - Math.max(xa, xb) - p,
                    );
                    const dy = Math.max(
                        Math.min(ya, yb) - p - y,
                        0,
                        y - Math.max(ya, yb) - p,
                    );
                    const lower = Math.hypot(dx, dy) - 1e-6;
                    if (lower > slop || lower > bestDistance) return;
                }
                const ref = locate(mark);
                const distance = shapeDistance(
                    shapeAt(ref.run, ref.i, transform),
                    x,
                    y,
                );
                if (
                    distance <= slop &&
                    (distance < bestDistance ||
                        (distance === bestDistance && mark > best))
                ) {
                    best = mark;
                    bestDistance = distance;
                }
            });
            return best < 0 ? null : locate(best);
        },
        inBox(left, top, right, bottom, transform) {
            if (total === 0) return [];
            const g = ensure();
            // a pixel more for the float error of the box mapped back (the check below decides)
            const reach = g.maxPad + 1;
            const [l, t, r, b] = widen(
                g,
                transform,
                layoutBox(
                    transform,
                    left - reach,
                    top - reach,
                    right + reach,
                    bottom + reach,
                ),
            );
            const size = sizeFactor(transform);
            const found: number[] = [];
            candidates(g, l, t, r, b, (mark) => {
                const p = g.pad[mark] as number;
                const k = g.bounds;
                // the mark's own box in pixels, with its pixel pad
                const [ml, mt, mr, mb] = [
                    k[mark * 4] as number,
                    k[mark * 4 + 1] as number,
                    k[mark * 4 + 2] as number,
                    k[mark * 4 + 3] as number,
                ];
                const radius = (g.arc[mark] as number) * size;
                // an arc: its centre in pixels, its radius by the size factor (as drawn)
                const cx = transform.x.map((ml + mr) / 2);
                const cy = transform.y.map((mt + mb) / 2);
                const xa = radius > 0 ? cx - radius : transform.x.map(ml);
                const xb = radius > 0 ? cx + radius : transform.x.map(mr);
                const ya = radius > 0 ? cy - radius : transform.y.map(mt);
                const yb = radius > 0 ? cy + radius : transform.y.map(mb);
                if (
                    Math.max(xa, xb) + p >= left &&
                    Math.min(xa, xb) - p <= right &&
                    Math.max(ya, yb) + p >= top &&
                    Math.min(ya, yb) - p <= bottom
                ) {
                    found.push(mark);
                }
            });
            found.sort((a, b) => a - b);
            return found.map(locate);
        },
    };
}
