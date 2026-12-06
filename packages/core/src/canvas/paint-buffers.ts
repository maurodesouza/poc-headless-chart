// The canvas painter's batch drawing over mark buffers (Epic G, #39): every shape kind traced
// straight from its columns through the view transform, consecutive marks of one look in one path
// (the app's style resolved once per buffers and style function, a small integer per mark), and
// a level of detail per shape kind that changes no lit pixel the exact frame would not light:
// - points under a device pixel of radius are stamped as squares (no arc to flatten);
// - polyline and polygon vertices closer than half a device pixel to the last one drawn are
//   skipped (the shape's own ends kept);
// - marks wholly outside the clip are not traced (points, rects, candles, boxes: their bounds are
//   their columns);
// - a gesture step past its budget draws a stable sample: the marks at a sample level or more
//   (`sampleLevelOf`, a hash of the mark's place: the same marks from one step to the next).
import type { ViewTransform } from "../coord/view-transform.ts";
import { sampleLevelOf } from "../hit/create-scatter-index.ts";
import type { Mark } from "../marks/mark.ts";
import {
    columnAt,
    type MarkBuffers,
    type MarkRun,
} from "../marks/mark-buffers.ts";
import { createMarkCursor, shapeAt } from "../marks/materialize-mark.ts";
import type { MarkStyle } from "./create-marks-painter.ts";
import { type TraceContext, traceMark } from "./trace-mark.ts";

/** The app's looks of every mark: a table of looks, and each mark's (0: not drawn). */
export interface BufferLooks {
    readonly table: readonly MarkStyle[];
    /** by drawing order: 0 skips the mark, `k` draws it with `table[k - 1]` */
    readonly of: Uint32Array;
}

/**
 * Each mark's look from the app's style function, read through one cursor (no `Mark` per mark);
 * looks are told apart by identity, so a style function that returns few objects batches well.
 */
export function resolveLooks(
    buffers: MarkBuffers,
    style: (mark: Mark) => MarkStyle | null,
): BufferLooks {
    const table: MarkStyle[] = [];
    const known = new Map<MarkStyle, number>();
    const of = new Uint32Array(buffers.count);
    const cursor = createMarkCursor(buffers);
    let order = 0;
    for (const run of buffers.runs) {
        for (let i = 0; i < run.length; i++, order++) {
            const look = style(cursor.at(run, i));
            if (!look) continue;
            let key = known.get(look);
            if (key === undefined) {
                table.push(look);
                key = table.length;
                known.set(look, key);
            }
            of[order] = key;
        }
    }
    return { table, of };
}

export interface PaintBuffersOptions {
    readonly transform: ViewTransform;
    /** device pixels per CSS pixel (the level of detail's unit); default 1 */
    readonly pixelRatio?: number;
    /** a box in CSS pixels: marks wholly outside it are not traced */
    readonly clip?: {
        readonly left: number;
        readonly top: number;
        readonly right: number;
        readonly bottom: number;
    };
    /** draws only the marks at this sample level or more (a gesture step's sample); default 0 */
    readonly level?: number;
    /** the marks in drawing order `[from, to)` (a progressive chunk); default all */
    readonly from?: number;
    readonly to?: number;
}

export interface BufferPaintStats {
    /** marks traced */
    readonly marks: number;
    /** paths filled or stroked: one per run of marks of one look (and per polygon) */
    readonly batches: number;
    /** marks outside the clip */
    readonly culled: number;
    /** vertices skipped by the level of detail, and points stamped as squares */
    readonly simplified: number;
}

/** marks per path at most: a path of tens of thousands of subpaths fills far slower than many */
const PATH_CHUNK = 256;

type Context = TraceContext & {
    beginPath(): void;
    fill(rule?: CanvasFillRule): void;
    stroke(): void;
    fillStyle: unknown;
    strokeStyle: unknown;
    lineWidth: number;
    globalAlpha: number;
};

/** Paints buffers' marks (a range, a sample) through a transform, batched by look. */
export function paintBuffers(
    context: Context,
    buffers: MarkBuffers,
    looks: BufferLooks,
    options: PaintBuffersOptions,
): BufferPaintStats {
    const { transform } = options;
    const ratio = options.pixelRatio ?? 1;
    const half = 0.5 / ratio;
    const level = options.level ?? 0;
    const from = options.from ?? 0;
    const to = Math.min(options.to ?? buffers.count, buffers.count);
    const clip = options.clip;
    const { x: ax, y: ay } = transform;
    const straight = ax.straight && ay.straight;
    // `pixel + k · (value - anchor)`: precise far from zero (a deep zoom into a time axis)
    const kx = ax.k;
    const x0 = ax.anchor;
    const px0 = ax.pixel;
    const ky = ay.k;
    const y0 = ay.anchor;
    const py0 = ay.pixel;
    const mapX = straight ? (v: number) => px0 + kx * (v - x0) : ax.map;
    const mapY = straight ? (v: number) => py0 + ky * (v - y0) : ay.map;
    /** a start and a length along x (or y): a reversed map keeps the length positive */
    const spanX = (start: number, length: number): [number, number] => {
        if (straight) {
            const a = px0 + kx * (start - x0);
            const size = Math.abs(kx) * length;
            return kx < 0 ? [a - size, size] : [a, size];
        }
        const a = ax.map(start);
        const b = ax.map(start + length);
        return [Math.min(a, b), Math.abs(b - a)];
    };
    const spanY = (start: number, length: number): [number, number] => {
        if (straight) {
            const a = py0 + ky * (start - y0);
            const size = Math.abs(ky) * length;
            return ky < 0 ? [a - size, size] : [a, size];
        }
        const a = ay.map(start);
        const b = ay.map(start + length);
        return [Math.min(a, b), Math.abs(b - a)];
    };
    const outside = (
        left: number,
        top: number,
        right: number,
        bottom: number,
    ) =>
        clip !== undefined &&
        (right < clip.left ||
            left > clip.right ||
            bottom < clip.top ||
            top > clip.bottom);

    let batches = 0;
    let marks = 0;
    let culled = 0;
    let simplified = 0;
    let current = 0;
    let open = false;
    let traced = 0;
    let rule: CanvasFillRule = "nonzero";
    const flush = () => {
        if (!open || current === 0) return;
        const look = looks.table[current - 1] as MarkStyle;
        context.globalAlpha = look.opacity ?? 1;
        if (look.fill) {
            context.fillStyle = look.fill;
            context.fill(rule);
        }
        if (look.stroke) {
            context.strokeStyle = look.stroke;
            context.lineWidth = look.lineWidth ?? 1;
            context.stroke();
        }
        batches += 1;
        open = false;
        traced = 0;
    };

    /** vertices `[from, to)` of a ring or a polyline, skipping those within half a pixel */
    const vertices = (
        xs: ArrayLike<number>,
        ys: ArrayLike<number>,
        first: number,
        last: number,
        close: boolean,
    ) => {
        let px = 0;
        let py = 0;
        for (let v = first; v < last; v++) {
            const x = mapX(xs[v] as number);
            const y = mapY(ys[v] as number);
            if (v === first) {
                context.moveTo(x, y);
            } else if (
                v < last - 1 &&
                Math.abs(x - px) < half &&
                Math.abs(y - py) < half
            ) {
                simplified += 1;
                continue;
            } else {
                context.lineTo(x, y);
            }
            px = x;
            py = y;
        }
        if (close && last > first) context.closePath();
    };

    /** traces mark `i` of a run; false when it was culled */
    const trace = (run: MarkRun, i: number): boolean => {
        switch (run.kind) {
            case "circle": {
                const cx = mapX(columnAt(run.cx, i));
                const cy = mapY(columnAt(run.cy, i));
                const r = columnAt(run.r, i);
                if (outside(cx - r, cy - r, cx + r, cy + r)) return false;
                if (!(r > 0)) return true;
                if (r * ratio <= 1) {
                    // a stamp: a square as wide as the point
                    simplified += 1;
                    context.rect(cx - r, cy - r, r * 2, r * 2);
                    return true;
                }
                context.moveTo(cx + r, cy);
                context.arc(cx, cy, r, 0, Math.PI * 2);
                context.closePath();
                return true;
            }
            case "rect": {
                const [x, width] = spanX(
                    columnAt(run.x, i),
                    columnAt(run.width, i),
                );
                const [y, height] = spanY(
                    columnAt(run.y, i),
                    columnAt(run.height, i),
                );
                if (outside(x, y, x + width, y + height)) return false;
                if (width > 0 && height > 0) context.rect(x, y, width, height);
                return true;
            }
            case "polygon": {
                const firstRing = run.markStart[i] as number;
                const lastRing = run.markStart[i + 1] as number;
                for (let j = firstRing; j < lastRing; j++) {
                    vertices(
                        run.xs,
                        run.ys,
                        run.ringStart[j] as number,
                        run.ringStart[j + 1] as number,
                        true,
                    );
                }
                return true;
            }
            case "polyline":
                vertices(
                    run.xs,
                    run.ys,
                    run.markStart[i] as number,
                    run.markStart[i + 1] as number,
                    false,
                );
                return true;
            case "candle":
            case "box": {
                const [x, width] = spanX(
                    columnAt(run.x, i),
                    columnAt(run.width, i),
                );
                const a = mapY(
                    columnAt(run.kind === "candle" ? run.high : run.max, i),
                );
                const b = mapY(
                    columnAt(run.kind === "candle" ? run.low : run.min, i),
                );
                if (outside(x, Math.min(a, b), x + width, Math.max(a, b))) {
                    return false;
                }
                traceMark(context, shapeAt(run, i, transform));
                return true;
            }
            default:
                traceMark(context, shapeAt(run, i, transform));
                return true;
        }
    };

    let order = 0;
    for (const run of buffers.runs) {
        const end = order + run.length;
        if (end <= from) {
            order = end;
            continue;
        }
        if (order >= to) break;
        const polygon = run.kind === "polygon";
        const startI = Math.max(0, from - order);
        const endI = Math.min(run.length, to - order);
        for (let i = startI; i < endI; i++) {
            const at = order + i;
            const look = looks.of[at] as number;
            if (look === 0) continue;
            if (level > 0 && sampleLevelOf(at) < level) continue;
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
            if (trace(run, i)) {
                traced += 1;
                marks += 1;
            } else {
                culled += 1;
            }
        }
        order = end;
    }
    flush();
    context.globalAlpha = 1;
    return { marks, batches, culled, simplified };
}
