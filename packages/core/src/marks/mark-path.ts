// SVG path data of a mark's shape. Arcs are drawn with SVG arc commands (angles clockwise from
// 12 o'clock, so a point at angle a is (cx + r sin a, cy - r cos a)).
import type { MarkShape } from "./mark.ts";

const TAU = Math.PI * 2;
const round = (value: number) => Math.round(value * 100) / 100;

function ringPath(points: Float64Array, close: boolean): string {
    let d = "";
    for (let i = 0; i + 1 < points.length; i += 2) {
        d += `${i === 0 ? "M" : "L"}${round(points[i] as number)},${round(points[i + 1] as number)}`;
    }
    return close && d ? `${d}Z` : d;
}

function arcPath(
    cx: number,
    cy: number,
    inner: number,
    outer: number,
    start: number,
    end: number,
): string {
    const sweep = end - start;
    if (sweep <= 0 || outer <= 0) return "";
    const at = (radius: number, angle: number) =>
        `${round(cx + radius * Math.sin(angle))},${round(cy - radius * Math.cos(angle))}`;
    if (sweep >= TAU - 1e-9) {
        // a full ring: two half arcs per circle (one arc command cannot close on itself)
        const half = start + Math.PI;
        const outerRing = `M${at(outer, start)}A${round(outer)},${round(outer)} 0 1 1 ${at(outer, half)}A${round(outer)},${round(outer)} 0 1 1 ${at(outer, start)}Z`;
        if (inner <= 0) return outerRing;
        return `${outerRing}M${at(inner, start)}A${round(inner)},${round(inner)} 0 1 0 ${at(inner, half)}A${round(inner)},${round(inner)} 0 1 0 ${at(inner, start)}Z`;
    }
    const large = sweep > Math.PI ? 1 : 0;
    let d = `M${at(outer, start)}A${round(outer)},${round(outer)} 0 ${large} 1 ${at(outer, end)}`;
    if (inner > 0) {
        d += `L${at(inner, end)}A${round(inner)},${round(inner)} 0 ${large} 0 ${at(inner, start)}`;
    } else {
        d += `L${round(cx)},${round(cy)}`;
    }
    return `${d}Z`;
}

/** The SVG path data of a shape (`""` for an empty one). */
export function markPath(shape: MarkShape): string {
    switch (shape.type) {
        case "arc":
            return arcPath(
                shape.cx,
                shape.cy,
                shape.innerRadius,
                shape.outerRadius,
                shape.startAngle,
                shape.endAngle,
            );
        case "rect":
            if (shape.width <= 0 || shape.height <= 0) return "";
            return `M${round(shape.x)},${round(shape.y)}h${round(shape.width)}v${round(shape.height)}h${round(-shape.width)}Z`;
        case "circle": {
            const { cx, cy, r } = shape;
            if (r <= 0) return "";
            return `M${round(cx - r)},${round(cy)}a${round(r)},${round(r)} 0 1 0 ${round(2 * r)},0a${round(r)},${round(r)} 0 1 0 ${round(-2 * r)},0Z`;
        }
        case "polygon":
            return shape.rings.map((ring) => ringPath(ring, true)).join("");
        case "polyline":
            return ringPath(shape.points, false);
        case "ribbon": {
            const { x0, y0, x1, y1, thickness } = shape;
            const half = thickness / 2;
            const mid = (x0 + x1) / 2;
            return `M${round(x0)},${round(y0 - half)}C${round(mid)},${round(y0 - half)} ${round(mid)},${round(y1 - half)} ${round(x1)},${round(y1 - half)}L${round(x1)},${round(y1 + half)}C${round(mid)},${round(y1 + half)} ${round(mid)},${round(y0 + half)} ${round(x0)},${round(y0 + half)}Z`;
        }
        case "candle": {
            const { x, width, open, high, low, close } = shape;
            const center = round(x + width / 2);
            if (shape.style === "ohlc") {
                return `M${center},${round(high)}V${round(low)}M${round(x)},${round(open)}H${center}M${center},${round(close)}H${round(x + width)}`;
            }
            const top = Math.min(open, close);
            const bottom = Math.max(open, close);
            const body = Math.max(1, bottom - top);
            return `M${center},${round(high)}V${round(top)}M${center},${round(top + body)}V${round(low)}M${round(x)},${round(top)}h${round(width)}v${round(body)}h${round(-width)}Z`;
        }
        case "box": {
            const { x, width, min, q1, median, q3, max } = shape;
            const center = round(x + width / 2);
            const top = Math.min(q1, q3);
            const height = Math.abs(q3 - q1);
            return `M${center},${round(max)}V${round(top)}M${center},${round(top + height)}V${round(min)}M${round(x + width / 4)},${round(max)}h${round(width / 2)}M${round(x + width / 4)},${round(min)}h${round(width / 2)}M${round(x)},${round(top)}h${round(width)}v${round(height)}h${round(-width)}ZM${round(x)},${round(median)}h${round(width)}`;
        }
    }
}
