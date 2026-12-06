// A layout's view: its marks and guides, with the two questions the engine asks of them: which
// mark stands for a point (focus, announcements), and which mark is under a pixel (hover, click).
// The pixel question goes through a uniform grid over the marks' bounds, built on first use, so a
// graph of thousands of nodes answers a hover in a few cells.
import type { PointRef } from "../model/chart-types.ts";
import type { Guide, LayoutFrame, Mark } from "./mark.ts";
import { shapeBounds, shapeDistance } from "./mark-hit.ts";

/** What a layout hands the engine and its renderers. */
export interface LayoutView {
    /** the marks, in drawing order (the last is on top) */
    readonly marks: readonly Mark[];
    readonly guides: readonly Guide[];
    readonly frame: LayoutFrame;
    /** the mark of a point, if it is drawn */
    markOf(point: PointRef): Mark | undefined;
    /** the mark under a pixel (or within the slop of a thin one), the topmost first */
    hit(x: number, y: number): Mark | null;
}

export interface LayoutViewOptions {
    readonly marks: readonly Mark[];
    readonly guides?: readonly Guide[];
    readonly frame: LayoutFrame;
    /** how far from a thin mark (a point, a link) a pixel still hits it; default 4 */
    readonly slop?: number;
    /** whether a mark answers a hit (default: every mark) */
    readonly hittable?: (mark: Mark) => boolean;
}

const CELL = 32;
const keyOf = (seriesId: string, index: number) => `${seriesId}\u0000${index}`;

/** A layout's view over its marks. */
export function createLayoutView(options: LayoutViewOptions): LayoutView {
    const { marks, frame } = options;
    const slop = options.slop ?? 4;
    let byPoint: Map<string, Mark> | undefined;
    let grid: Map<number, number[]> | undefined;

    const cellKey = (column: number, row: number) => column * 65_536 + row;
    const buildGrid = () => {
        const cells = new Map<number, number[]>();
        marks.forEach((mark, index) => {
            if (options.hittable && !options.hittable(mark)) return;
            const [left, top, right, bottom] = shapeBounds(mark.shape);
            if (!Number.isFinite(left + top + right + bottom)) return;
            const c0 = Math.floor((left - slop) / CELL);
            const c1 = Math.floor((right + slop) / CELL);
            const r0 = Math.floor((top - slop) / CELL);
            const r1 = Math.floor((bottom + slop) / CELL);
            for (let column = c0; column <= c1; column++) {
                for (let row = r0; row <= r1; row++) {
                    const key = cellKey(column, row);
                    const list = cells.get(key);
                    if (list) list.push(index);
                    else cells.set(key, [index]);
                }
            }
        });
        return cells;
    };

    return Object.freeze({
        marks,
        guides: options.guides ?? [],
        frame,
        markOf(point: PointRef) {
            if (!byPoint) {
                byPoint = new Map();
                for (const mark of marks) {
                    // the first mark of a point is its main one (a candle before its volume bar)
                    const key = keyOf(mark.seriesId, mark.index);
                    if (!byPoint.has(key)) byPoint.set(key, mark);
                }
            }
            return byPoint.get(keyOf(point.seriesId, point.index));
        },
        hit(x: number, y: number) {
            grid ??= buildGrid();
            const candidates = grid.get(
                cellKey(Math.floor(x / CELL), Math.floor(y / CELL)),
            );
            if (!candidates) return null;
            let best: Mark | null = null;
            let bestDistance = Number.POSITIVE_INFINITY;
            for (const index of candidates) {
                const mark = marks[index] as Mark;
                const distance = shapeDistance(mark.shape, x, y);
                // later marks are drawn on top: a tie goes to the later one
                if (distance <= slop && distance <= bestDistance) {
                    best = mark;
                    bestDistance = distance;
                }
            }
            return best;
        },
    });
}
