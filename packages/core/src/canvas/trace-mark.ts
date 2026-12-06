// A mark's shape traced on a 2D context (the canvas twin of `marks/mark-path.ts`, the same
// geometry): the caller begins the path, traces any number of shapes, and fills or strokes once.
import type { MarkShape } from "../marks/mark.ts";

/** The part of a 2D context a trace uses. */
export interface TraceContext {
    moveTo(x: number, y: number): void;
    lineTo(x: number, y: number): void;
    bezierCurveTo(
        c1x: number,
        c1y: number,
        c2x: number,
        c2y: number,
        x: number,
        y: number,
    ): void;
    arc(
        x: number,
        y: number,
        r: number,
        start: number,
        end: number,
        counterclockwise?: boolean,
    ): void;
    rect(x: number, y: number, width: number, height: number): void;
    closePath(): void;
}

/** 12 o'clock clockwise (marks) to the canvas' 3 o'clock clockwise. */
const canvasAngle = (angle: number) => angle - Math.PI / 2;

function ring(context: TraceContext, points: Float64Array, close: boolean) {
    for (let i = 0; i + 1 < points.length; i += 2) {
        if (i === 0)
            context.moveTo(points[i] as number, points[i + 1] as number);
        else context.lineTo(points[i] as number, points[i + 1] as number);
    }
    if (close && points.length >= 2) context.closePath();
}

export function traceMark(context: TraceContext, shape: MarkShape): void {
    switch (shape.type) {
        case "arc": {
            const { cx, cy, innerRadius, outerRadius, startAngle, endAngle } =
                shape;
            if (endAngle <= startAngle || outerRadius <= 0) return;
            const start = canvasAngle(startAngle);
            const end = canvasAngle(endAngle);
            context.moveTo(
                cx + outerRadius * Math.cos(start),
                cy + outerRadius * Math.sin(start),
            );
            context.arc(cx, cy, outerRadius, start, end);
            if (innerRadius > 0) {
                context.lineTo(
                    cx + innerRadius * Math.cos(end),
                    cy + innerRadius * Math.sin(end),
                );
                context.arc(cx, cy, innerRadius, end, start, true);
            } else {
                context.lineTo(cx, cy);
            }
            context.closePath();
            return;
        }
        case "rect":
            if (shape.width > 0 && shape.height > 0) {
                context.rect(shape.x, shape.y, shape.width, shape.height);
            }
            return;
        case "circle":
            if (shape.r > 0) {
                context.moveTo(shape.cx + shape.r, shape.cy);
                context.arc(shape.cx, shape.cy, shape.r, 0, Math.PI * 2);
                context.closePath();
            }
            return;
        case "polygon":
            for (const points of shape.rings) ring(context, points, true);
            return;
        case "polyline":
            ring(context, shape.points, false);
            return;
        case "ribbon": {
            const { x0, y0, x1, y1, thickness } = shape;
            const half = thickness / 2;
            const mid = (x0 + x1) / 2;
            context.moveTo(x0, y0 - half);
            context.bezierCurveTo(
                mid,
                y0 - half,
                mid,
                y1 - half,
                x1,
                y1 - half,
            );
            context.lineTo(x1, y1 + half);
            context.bezierCurveTo(
                mid,
                y1 + half,
                mid,
                y0 + half,
                x0,
                y0 + half,
            );
            context.closePath();
            return;
        }
        case "candle": {
            const { x, width, open, high, low, close } = shape;
            const center = x + width / 2;
            if (shape.style === "ohlc") {
                context.moveTo(center, high);
                context.lineTo(center, low);
                context.moveTo(x, open);
                context.lineTo(center, open);
                context.moveTo(center, close);
                context.lineTo(x + width, close);
                return;
            }
            const top = Math.min(open, close);
            const body = Math.max(1, Math.max(open, close) - top);
            context.moveTo(center, high);
            context.lineTo(center, top);
            context.moveTo(center, top + body);
            context.lineTo(center, low);
            context.rect(x, top, width, body);
            return;
        }
        case "box": {
            const { x, width, min, q1, median, q3, max } = shape;
            const center = x + width / 2;
            const top = Math.min(q1, q3);
            const height = Math.abs(q3 - q1);
            context.moveTo(center, max);
            context.lineTo(center, top);
            context.moveTo(center, top + height);
            context.lineTo(center, min);
            context.moveTo(x + width / 4, max);
            context.lineTo(x + (3 * width) / 4, max);
            context.moveTo(x + width / 4, min);
            context.lineTo(x + (3 * width) / 4, min);
            context.rect(x, top, width, height);
            context.moveTo(x, median);
            context.lineTo(x + width, median);
            return;
        }
    }
}
