// The plain references the buffer pipeline is checked against, now that the Mark[] path is gone
// (Epic H, #44): a view that hits by brute force over its marks, and a paint that traces the marks
// one by one. Neither is fast; both are the obvious reading of a mark list.
import type { MarkStyle } from "../../src/canvas/create-marks-painter.ts";
import { traceMark } from "../../src/canvas/trace-mark.ts";
import type { LayoutView } from "../../src/marks/layout-view.ts";
import type { Guide, LayoutFrame, Mark } from "../../src/marks/mark.ts";
import { shapeBounds, shapeDistance } from "../../src/marks/mark-hit.ts";
import type { PointRef } from "../../src/model/chart-types.ts";

export interface ReferenceViewOptions {
    readonly marks: readonly Mark[];
    readonly guides?: readonly Guide[];
    readonly frame: LayoutFrame;
    /** how far from a thin mark a pixel still hits it; default 4 */
    readonly slop?: number;
}

/** A view over a mark list: the first mark of a point, and the nearest mark within the slop. */
export function referenceView(options: ReferenceViewOptions): LayoutView {
    const { marks, frame } = options;
    const slop = options.slop ?? 4;
    // each mark's bounds, once: a pixel outside them and the slop is no hit (a prefilter only)
    let bounds: Float64Array | undefined;
    const boundsOf = () => {
        const all = new Float64Array(marks.length * 4);
        marks.forEach((mark, i) => {
            all.set(shapeBounds(mark.shape), i * 4);
        });
        return all;
    };
    return {
        marks,
        guides: options.guides ?? [],
        frame,
        markOf: (point: PointRef) =>
            marks.find(
                (mark) =>
                    mark.seriesId === point.seriesId &&
                    mark.index === point.index,
            ),
        hit(x: number, y: number) {
            let best: Mark | null = null;
            let bestDistance = Number.POSITIVE_INFINITY;
            bounds ??= boundsOf();
            for (let i = 0; i < marks.length; i++) {
                const o = i * 4;
                if (
                    x < (bounds[o] as number) - slop ||
                    x > (bounds[o + 2] as number) + slop ||
                    y < (bounds[o + 1] as number) - slop ||
                    y > (bounds[o + 3] as number) + slop
                )
                    continue;
                const mark = marks[i] as Mark;
                const distance = shapeDistance(mark.shape, x, y);
                // later marks are drawn on top: a tie goes to the later one
                if (distance <= slop && distance <= bestDistance) {
                    best = mark;
                    bestDistance = distance;
                }
            }
            return best;
        },
    };
}

const PATH_CHUNK = 256;

/**
 * Paints marks in drawing order, batching consecutive marks of one look into a path of at most
 * 256 traces; a polygon is a path of its own, filled even-odd. Returns the batches.
 */
export function referencePaint(
    context: CanvasRenderingContext2D,
    marks: readonly Mark[],
    style: (mark: Mark) => MarkStyle | null,
): number {
    let batches = 0;
    let current: MarkStyle | null = null;
    let open = false;
    let traced = 0;
    let rule: CanvasFillRule = "nonzero";
    const flush = () => {
        if (!open || !current) return;
        context.globalAlpha = current.opacity ?? 1;
        if (current.fill) {
            context.fillStyle = current.fill;
            context.fill(rule);
        }
        if (current.stroke) {
            context.strokeStyle = current.stroke;
            context.lineWidth = current.lineWidth ?? 1;
            context.stroke();
        }
        batches += 1;
        open = false;
        traced = 0;
    };
    for (const mark of marks) {
        const look = style(mark);
        if (!look) continue;
        const polygon = mark.shape.type === "polygon";
        if (
            look !== current ||
            polygon ||
            rule === "evenodd" ||
            traced >= PATH_CHUNK
        ) {
            flush();
            current = look;
        }
        if (!open) {
            context.beginPath();
            open = true;
            rule = polygon ? "evenodd" : "nonzero";
        }
        traceMark(context, mark.shape);
        traced += 1;
    }
    flush();
    context.globalAlpha = 1;
    return batches;
}
