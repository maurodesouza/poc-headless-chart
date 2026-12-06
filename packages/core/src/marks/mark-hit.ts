// Hit-testing a mark's shape at a pixel: the distance from the pixel to the shape, 0 inside it.
// Sectors are tested by angle and radius (no path, no canvas), polygons by even-odd crossing
// with holes, polylines by the distance to their segments less half their width.
import type { MarkShape } from "./mark.ts";

const TAU = Math.PI * 2;

/** The angle of `(x, y)` around `(cx, cy)`, clockwise from 12 o'clock, in [0, 2π). */
export function angleOf(cx: number, cy: number, x: number, y: number): number {
    const angle = Math.atan2(x - cx, cy - y);
    return angle < 0 ? angle + TAU : angle;
}

/** Whether `angle` lies in `[start, end]` (any turn: the sweep may cross 12 o'clock). */
export function inSweep(angle: number, start: number, end: number): boolean {
    if (end - start >= TAU) return true;
    const from = ((start % TAU) + TAU) % TAU;
    const offset = (((angle - from) % TAU) + TAU) % TAU;
    return offset <= end - start;
}

/** Even-odd containment of a point in closed rings (holes are rings). */
export function inRings(
    rings: readonly Float64Array[],
    x: number,
    y: number,
): boolean {
    let inside = false;
    for (const ring of rings) {
        const count = ring.length >> 1;
        for (let i = 0, j = count - 1; i < count; j = i++) {
            const xi = ring[2 * i] as number;
            const yi = ring[2 * i + 1] as number;
            const xj = ring[2 * j] as number;
            const yj = ring[2 * j + 1] as number;
            if (
                yi > y !== yj > y &&
                x < ((xj - xi) * (y - yi)) / (yj - yi) + xi
            ) {
                inside = !inside;
            }
        }
    }
    return inside;
}

function segmentDistance(
    x: number,
    y: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
): number {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const length = dx * dx + dy * dy;
    const t =
        length === 0
            ? 0
            : Math.max(
                  0,
                  Math.min(1, ((x - x1) * dx + (y - y1) * dy) / length),
              );
    return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
}

function rectDistance(
    x: number,
    y: number,
    left: number,
    top: number,
    width: number,
    height: number,
): number {
    const dx = Math.max(left - x, 0, x - (left + width));
    const dy = Math.max(top - y, 0, y - (top + height));
    return Math.hypot(dx, dy);
}

/** The bounding box of a shape: `[left, top, right, bottom]`. */
export function shapeBounds(
    shape: MarkShape,
): readonly [number, number, number, number] {
    switch (shape.type) {
        case "arc":
            return [
                shape.cx - shape.outerRadius,
                shape.cy - shape.outerRadius,
                shape.cx + shape.outerRadius,
                shape.cy + shape.outerRadius,
            ];
        case "rect":
            return [
                shape.x,
                shape.y,
                shape.x + shape.width,
                shape.y + shape.height,
            ];
        case "circle":
            return [
                shape.cx - shape.r,
                shape.cy - shape.r,
                shape.cx + shape.r,
                shape.cy + shape.r,
            ];
        case "polygon":
        case "polyline": {
            let left = Number.POSITIVE_INFINITY;
            let top = Number.POSITIVE_INFINITY;
            let right = Number.NEGATIVE_INFINITY;
            let bottom = Number.NEGATIVE_INFINITY;
            const lists =
                shape.type === "polygon" ? shape.rings : [shape.points];
            for (const ring of lists) {
                for (let i = 0; i + 1 < ring.length; i += 2) {
                    const px = ring[i] as number;
                    const py = ring[i + 1] as number;
                    if (px < left) left = px;
                    if (px > right) right = px;
                    if (py < top) top = py;
                    if (py > bottom) bottom = py;
                }
            }
            const pad = shape.type === "polyline" ? shape.width / 2 : 0;
            return [left - pad, top - pad, right + pad, bottom + pad];
        }
        case "ribbon": {
            const half = shape.thickness / 2;
            return [
                Math.min(shape.x0, shape.x1),
                Math.min(shape.y0, shape.y1) - half,
                Math.max(shape.x0, shape.x1),
                Math.max(shape.y0, shape.y1) + half,
            ];
        }
        case "candle":
            return [
                shape.x,
                Math.min(shape.high, shape.low),
                shape.x + shape.width,
                Math.max(shape.high, shape.low),
            ];
        case "box":
            return [
                shape.x,
                Math.min(shape.max, shape.min),
                shape.x + shape.width,
                Math.max(shape.max, shape.min),
            ];
    }
}

/** How far `(x, y)` is from a shape, in pixels: 0 inside (or on) it. */
export function shapeDistance(shape: MarkShape, x: number, y: number): number {
    switch (shape.type) {
        case "arc": {
            const radius = Math.hypot(x - shape.cx, y - shape.cy);
            const inRadius =
                radius >= shape.innerRadius && radius <= shape.outerRadius;
            const angle = angleOf(shape.cx, shape.cy, x, y);
            if (inRadius && inSweep(angle, shape.startAngle, shape.endAngle))
                return 0;
            return Number.POSITIVE_INFINITY;
        }
        case "rect":
            return rectDistance(
                x,
                y,
                shape.x,
                shape.y,
                shape.width,
                shape.height,
            );
        case "circle":
            return Math.max(
                0,
                Math.hypot(x - shape.cx, y - shape.cy) - shape.r,
            );
        case "polygon":
            return inRings(shape.rings, x, y) ? 0 : Number.POSITIVE_INFINITY;
        case "polyline": {
            let best = Number.POSITIVE_INFINITY;
            const points = shape.points;
            for (let i = 0; i + 3 < points.length; i += 2) {
                const d = segmentDistance(
                    x,
                    y,
                    points[i] as number,
                    points[i + 1] as number,
                    points[i + 2] as number,
                    points[i + 3] as number,
                );
                if (d < best) best = d;
            }
            return Math.max(0, best - shape.width / 2);
        }
        case "ribbon": {
            const { x0, y0, x1, y1, thickness } = shape;
            if (x < Math.min(x0, x1) || x > Math.max(x0, x1))
                return Number.POSITIVE_INFINITY;
            // the centre line is the cubic of markPath (control points at the middle x): y
            // follows 3t² - 2t³, and x(t) is monotone, so t is found by bisection
            let low = 0;
            let high = 1;
            const xAt = (t: number) =>
                x0 + (x1 - x0) * (1.5 * t - 1.5 * t * t + t * t * t);
            for (let i = 0; i < 24; i++) {
                const mid = (low + high) / 2;
                if (xAt(mid) < x === x0 < x1) low = mid;
                else high = mid;
            }
            const t = (low + high) / 2;
            const center = y0 + (y1 - y0) * (3 * t * t - 2 * t * t * t);
            return Math.max(0, Math.abs(y - center) - thickness / 2);
        }
        case "candle":
        case "box": {
            const [left, top, right, bottom] = shapeBounds(shape);
            return rectDistance(x, y, left, top, right - left, bottom - top);
        }
    }
}
