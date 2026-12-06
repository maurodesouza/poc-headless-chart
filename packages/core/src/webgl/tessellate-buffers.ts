// Mark buffers as WebGL geometry (Epic G, #39), once per buffers and looks, in the layout's own
// space less an origin (so a viewport step is uniforms only). Each shape kind gives what the
// canvas would fill and stroke for it (`canvas/trace-mark.ts`, the same subpaths):
// - fills as triangles: rects, arc sectors and rings, ribbons, candle and box bodies; a polygon
//   as a fan per ring plus a cover, filled even-odd through the stencil; filled polylines of one
//   look as their fans plus one cover, filled non-zero (the canvas' one shared path);
// - points as circle instances (a radius in pixels);
// - every outline as stroke segments, drawn as capsules the look's line wide.
// Consecutive marks of one look are one batch, a polygon a batch of its own, as on the canvas.

import {
    columnAt,
    type MarkBuffers,
    type MarkRun,
} from "../marks/mark-buffers.ts";
import type { BufferLooks } from "../marks/resolve-looks.ts";

/** A range of a geometry stream: its first item and how many. */
export interface StreamRange {
    readonly start: number;
    readonly count: number;
}

/** Marks of one look drawn together. */
export interface GeometryBatch {
    /** the look, an index into the looks' table */
    readonly look: number;
    /** fill triangles' vertices (a polygon: its fans) */
    readonly fill: StreamRange;
    /**
     * a polygon's cover (its bounds as two triangles): filled where the fans left odd; or, with
     * `nonzero`, where the fans' winding is not zero
     */
    readonly cover?: StreamRange;
    /** filled polylines: their fans count the winding (the canvas' non-zero rule) */
    readonly nonzero?: boolean;
    readonly circles: StreamRange;
    readonly segments: StreamRange;
    /** its marks' y is pixels (`MarkRun.yInPixels`): only x follows the transform */
    readonly yInPixels?: boolean;
}

/** floats per fill vertex */
export const FILL_FLOATS = 6;

export interface Tessellation {
    /** the origin every position is less (float32 keeps its precision near it) */
    readonly originX: number;
    readonly originY: number;
    /**
     * `[x, y, offsetX, offsetY, pixelX, pixelY]` per triangle vertex: a place, an offset in layout
     * units scaled by the size factor (an arc's rim around its centre) and one in pixels (a
     * candle body's least height)
     */
    readonly fills: Float32Array;
    /** `[cx, cy, r]` per point (r in pixels) */
    readonly circles: Float32Array;
    /** `[x0, y0, offsetX0, offsetY0, x1, y1, offsetX1, offsetY1]` per stroke segment */
    readonly segments: Float32Array;
    readonly batches: readonly GeometryBatch[];
}

class Floats {
    data = new Float32Array(1024);
    length = 0;
    push(...values: number[]) {
        if (this.length + values.length > this.data.length) {
            const next = new Float32Array(
                Math.max(this.data.length * 2, this.length + values.length),
            );
            next.set(this.data);
            this.data = next;
        }
        for (const value of values) this.data[this.length++] = value;
    }
    take() {
        return this.data.slice(0, this.length);
    }
}

/** at most this many radians per arc step */
const ARC_STEP = Math.PI / 90;
/** steps per ribbon edge */
const CURVE_STEPS = 24;

/** The geometry of every mark of the buffers, batched by look. */
export function tessellateBuffers(
    buffers: MarkBuffers,
    looks: BufferLooks,
): Tessellation {
    // the first finite anchor as the origin
    let originX = 0;
    let originY = 0;
    find: for (const run of buffers.runs) {
        for (let i = 0; i < run.length; i++) {
            const x = columnAt(run.anchorX, i);
            const y = columnAt(run.anchorY, i);
            if (Number.isFinite(x) && Number.isFinite(y)) {
                originX = x;
                originY = y;
                break find;
            }
        }
    }
    const fills = new Floats();
    const circles = new Floats();
    const segments = new Floats();
    const batches: GeometryBatch[] = [];
    let open:
        | {
              look: number;
              fill: number;
              circles: number;
              segments: number;
              polygon: boolean;
              /** filled polylines, filled non-zero */
              winding: boolean;
              yInPixels: boolean;
          }
        | undefined;
    let cover: StreamRange | undefined;
    /** the bounds of a non-zero batch's fans so far */
    let wound = [
        Number.POSITIVE_INFINITY,
        Number.POSITIVE_INFINITY,
        Number.NEGATIVE_INFINITY,
        Number.NEGATIVE_INFINITY,
    ];
    const close = () => {
        if (!open) return;
        if (open.winding) {
            const [left, top, right, bottom] = wound as [
                number,
                number,
                number,
                number,
            ];
            if (left <= right && top <= bottom) {
                const start = fills.length / FILL_FLOATS;
                quad(left, top, right - left, bottom - top);
                cover = { start, count: 6 };
            }
            wound = [
                Number.POSITIVE_INFINITY,
                Number.POSITIVE_INFINITY,
                Number.NEGATIVE_INFINITY,
                Number.NEGATIVE_INFINITY,
            ];
        }
        batches.push({
            look: open.look,
            // a polygon's fans end where its cover starts
            fill: {
                start: open.fill,
                count:
                    (cover ? cover.start : fills.length / FILL_FLOATS) -
                    open.fill,
            },
            ...(cover ? { cover } : {}),
            circles: {
                start: open.circles,
                count: circles.length / 3 - open.circles,
            },
            segments: {
                start: open.segments,
                count: segments.length / 8 - open.segments,
            },
            ...(open.winding && cover ? { nonzero: true } : {}),
            ...(open.yInPixels ? { yInPixels: true } : {}),
        });
        open = undefined;
        cover = undefined;
    };

    const fx = (x: number) => x - originX;
    const fy = (y: number) => y - originY;
    const triangle = (
        ax: number,
        ay: number,
        bx: number,
        by: number,
        cx: number,
        cy: number,
    ) =>
        fills.push(
            fx(ax),
            fy(ay),
            0,
            0,
            0,
            0,
            fx(bx),
            fy(by),
            0,
            0,
            0,
            0,
            fx(cx),
            fy(cy),
            0,
            0,
            0,
            0,
        );
    /** a vertex at a centre plus an offset (an arc's rim) */
    const rim = (x: number, y: number, ox: number, oy: number) =>
        fills.push(fx(x), fy(y), ox, oy, 0, 0);
    /** a vertex at a place plus an offset in pixels */
    const nudged = (x: number, y: number, px: number, py: number) =>
        fills.push(fx(x), fy(y), 0, 0, px, py);
    const quad = (x: number, y: number, w: number, h: number) => {
        triangle(x, y, x + w, y, x + w, y + h);
        triangle(x, y, x + w, y + h, x, y + h);
    };
    const segment = (ax: number, ay: number, bx: number, by: number) =>
        segments.push(fx(ax), fy(ay), 0, 0, fx(bx), fy(by), 0, 0);
    /** a segment between two rim points of one centre */
    const rimSegment = (
        x: number,
        y: number,
        ax: number,
        ay: number,
        bx: number,
        by: number,
    ) => segments.push(fx(x), fy(y), ax, ay, fx(x), fy(y), bx, by);
    /** an outline through points `[x0, y0, ...]`, closed or not */
    const outline = (points: readonly number[], closed: boolean) => {
        for (let p = 0; p + 3 < points.length; p += 2) {
            segment(
                points[p] as number,
                points[p + 1] as number,
                points[p + 2] as number,
                points[p + 3] as number,
            );
        }
        if (closed && points.length >= 4) {
            segment(
                points[points.length - 2] as number,
                points[points.length - 1] as number,
                points[0] as number,
                points[1] as number,
            );
        }
    };
    const rectOf = (x: number, y: number, w: number, h: number) => {
        quad(x, y, w, h);
        outline([x, y, x + w, y, x + w, y + h, x, y + h], true);
    };
    /** rings filled even-odd: a fan per ring, and their bounds as the cover */
    const evenOdd = (rings: readonly (readonly number[])[]) => {
        let left = Number.POSITIVE_INFINITY;
        let top = Number.POSITIVE_INFINITY;
        let right = Number.NEGATIVE_INFINITY;
        let bottom = Number.NEGATIVE_INFINITY;
        for (const ring of rings) {
            const x0 = ring[0] as number;
            const y0 = ring[1] as number;
            for (let p = 2; p + 3 < ring.length; p += 2) {
                triangle(
                    x0,
                    y0,
                    ring[p] as number,
                    ring[p + 1] as number,
                    ring[p + 2] as number,
                    ring[p + 3] as number,
                );
            }
            for (let p = 0; p + 1 < ring.length; p += 2) {
                left = Math.min(left, ring[p] as number);
                right = Math.max(right, ring[p] as number);
                top = Math.min(top, ring[p + 1] as number);
                bottom = Math.max(bottom, ring[p + 1] as number);
            }
        }
        if (!(left <= right && top <= bottom)) return;
        if (open?.winding) {
            // a non-zero batch: one cover over every polyline's fans, at its close
            wound = [
                Math.min(wound[0] as number, left),
                Math.min(wound[1] as number, top),
                Math.max(wound[2] as number, right),
                Math.max(wound[3] as number, bottom),
            ];
            return;
        }
        const start = fills.length / FILL_FLOATS;
        quad(left, top, right - left, bottom - top);
        cover = { start, count: 6 };
    };

    const mark = (run: MarkRun, i: number, filled: boolean) => {
        const c = columnAt;
        switch (run.kind) {
            case "circle": {
                const r = c(run.r, i);
                if (r > 0) circles.push(fx(c(run.cx, i)), fy(c(run.cy, i)), r);
                return;
            }
            case "rect": {
                const w = c(run.width, i);
                const h = c(run.height, i);
                if (w > 0 && h > 0) rectOf(c(run.x, i), c(run.y, i), w, h);
                return;
            }
            case "arc": {
                // the rim as offsets from the centre (layout units, scaled by the size factor)
                const cx = c(run.cx, i);
                const cy = c(run.cy, i);
                const inner = c(run.innerRadius, i);
                const outer = c(run.outerRadius, i);
                const start = c(run.startAngle, i) - Math.PI / 2;
                const end = c(run.endAngle, i) - Math.PI / 2;
                if (end <= start || outer <= 0) return;
                const steps = Math.max(1, Math.ceil((end - start) / ARC_STEP));
                const at = (r: number, k: number): [number, number] => {
                    const a = start + ((end - start) * k) / steps;
                    return [r * Math.cos(a), r * Math.sin(a)];
                };
                const path: [number, number][] = [];
                for (let k = 0; k <= steps; k++) path.push(at(outer, k));
                for (let k = 0; k < steps; k++) {
                    const [ax, ay] = at(outer, k);
                    const [bx, by] = at(outer, k + 1);
                    if (inner > 0) {
                        const [px, py] = at(inner, k);
                        const [qx, qy] = at(inner, k + 1);
                        rim(cx, cy, ax, ay);
                        rim(cx, cy, bx, by);
                        rim(cx, cy, qx, qy);
                        rim(cx, cy, ax, ay);
                        rim(cx, cy, qx, qy);
                        rim(cx, cy, px, py);
                    } else {
                        rim(cx, cy, 0, 0);
                        rim(cx, cy, ax, ay);
                        rim(cx, cy, bx, by);
                    }
                }
                if (inner > 0) {
                    for (let k = steps; k >= 0; k--) path.push(at(inner, k));
                } else {
                    path.push([0, 0]);
                }
                for (let p = 0; p < path.length; p++) {
                    const [ax, ay] = path[p] as [number, number];
                    const [bx, by] = path[(p + 1) % path.length] as [
                        number,
                        number,
                    ];
                    rimSegment(cx, cy, ax, ay, bx, by);
                }
                return;
            }
            case "polygon":
            case "polyline": {
                const rings: number[][] = [];
                const ringBounds: [number, number][] = [];
                if (run.kind === "polygon") {
                    const first = run.markStart[i] as number;
                    const last = run.markStart[i + 1] as number;
                    for (let j = first; j < last; j++) {
                        ringBounds.push([
                            run.ringStart[j] as number,
                            run.ringStart[j + 1] as number,
                        ]);
                    }
                } else {
                    ringBounds.push([
                        run.markStart[i] as number,
                        run.markStart[i + 1] as number,
                    ]);
                }
                for (const [from, to] of ringBounds) {
                    const ring: number[] = [];
                    for (let v = from; v < to; v++) {
                        ring.push(run.xs[v] as number, run.ys[v] as number);
                    }
                    rings.push(ring);
                    outline(ring, run.kind === "polygon");
                }
                if (filled) evenOdd(rings);
                return;
            }
            case "ribbon": {
                const x0 = c(run.x0, i);
                const y0 = c(run.y0, i);
                const x1 = c(run.x1, i);
                const y1 = c(run.y1, i);
                const half = c(run.thickness, i) / 2;
                const mid = (x0 + x1) / 2;
                // the cubic of each edge: horizontal tangents at both ends
                const edge = (t: number, offset: number): [number, number] => {
                    const u = 1 - t;
                    const x =
                        u * u * u * x0 +
                        3 * u * u * t * mid +
                        3 * u * t * t * mid +
                        t * t * t * x1;
                    const y =
                        (u * u * u + 3 * u * u * t) * y0 +
                        (3 * u * t * t + t * t * t) * y1;
                    return [x, y + offset];
                };
                const top: number[] = [];
                const bottom: number[] = [];
                for (let k = 0; k <= CURVE_STEPS; k++) {
                    top.push(...edge(k / CURVE_STEPS, -half));
                    bottom.push(...edge(k / CURVE_STEPS, half));
                }
                for (let k = 0; k < CURVE_STEPS; k++) {
                    const a = k * 2;
                    triangle(
                        top[a] as number,
                        top[a + 1] as number,
                        top[a + 2] as number,
                        top[a + 3] as number,
                        bottom[a + 2] as number,
                        bottom[a + 3] as number,
                    );
                    triangle(
                        top[a] as number,
                        top[a + 1] as number,
                        bottom[a + 2] as number,
                        bottom[a + 3] as number,
                        bottom[a] as number,
                        bottom[a + 1] as number,
                    );
                }
                const back: number[] = [];
                for (let k = CURVE_STEPS; k >= 0; k--) {
                    back.push(
                        bottom[k * 2] as number,
                        bottom[k * 2 + 1] as number,
                    );
                }
                outline([...top, ...back], true);
                return;
            }
            case "candle": {
                const x = c(run.x, i);
                const width = c(run.width, i);
                const open = c(run.open, i);
                const high = c(run.high, i);
                const low = c(run.low, i);
                const close = c(run.close, i);
                const center = x + width / 2;
                if (c(run.ohlc, i) === 1) {
                    segment(center, high, center, low);
                    segment(x, open, center, open);
                    segment(center, close, x + width, close);
                    return;
                }
                // the body, and at least a pixel of it: a pixel-high band on its middle (the
                // stencil fills each pixel once, so the two never add up)
                const top = Math.min(open, close);
                const bottom = Math.max(open, close);
                segment(center, high, center, top);
                segment(center, bottom, center, low);
                const middle = (top + bottom) / 2;
                nudged(x, middle, 0, -0.5);
                nudged(x + width, middle, 0, -0.5);
                nudged(x + width, middle, 0, 0.5);
                nudged(x, middle, 0, -0.5);
                nudged(x + width, middle, 0, 0.5);
                nudged(x, middle, 0, 0.5);
                if (bottom > top) quad(x, top, width, bottom - top);
                outline(
                    [x, top, x + width, top, x + width, bottom, x, bottom],
                    true,
                );
                return;
            }
            case "box": {
                const x = c(run.x, i);
                const width = c(run.width, i);
                const min = c(run.min, i);
                const q1 = c(run.q1, i);
                const median = c(run.median, i);
                const q3 = c(run.q3, i);
                const max = c(run.max, i);
                const center = x + width / 2;
                const top = Math.min(q1, q3);
                const height = Math.abs(q3 - q1);
                segment(center, max, center, top);
                segment(center, top + height, center, min);
                segment(x + width / 4, max, x + (3 * width) / 4, max);
                segment(x + width / 4, min, x + (3 * width) / 4, min);
                rectOf(x, top, width, height);
                segment(x, median, x + width, median);
                return;
            }
        }
    };

    let order = 0;
    for (const run of buffers.runs) {
        const yInPixels = run.yInPixels === true;
        for (let i = 0; i < run.length; i++, order++) {
            const look = looks.of[order] as number;
            if (look === 0) continue;
            const filled = looks.table[look - 1]?.fill !== undefined;
            const alone = run.kind === "polygon" && filled;
            const winding = run.kind === "polyline" && filled;
            if (
                !open ||
                open.look !== look ||
                open.polygon ||
                alone ||
                open.winding !== winding ||
                open.yInPixels !== yInPixels
            ) {
                close();
                open = {
                    look,
                    fill: fills.length / FILL_FLOATS,
                    circles: circles.length / 3,
                    segments: segments.length / 8,
                    polygon: alone,
                    winding,
                    yInPixels,
                };
            }
            mark(run, i, filled);
        }
    }
    close();
    return {
        originX,
        originY,
        fills: fills.take(),
        circles: circles.take(),
        segments: segments.take(),
        batches,
    };
}
