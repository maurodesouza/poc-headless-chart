// Marks on demand (Epic G, #38): a mark of the buffers as a `Mark` object in the element's pixels,
// made only when something asks for it (the hovered, focused and selected marks, the SVG renderer
// of a small chart, an accessibility query). A cursor reads a mark's values in place for the app's
// style function, without making one.
import {
    type AxisTransform,
    identityTransform,
    runTransform,
    sizeFactor,
    type ViewTransform,
} from "../coord/view-transform.ts";
import type { Mark, MarkShape } from "./mark.ts";
import {
    columnAt,
    indexAt,
    type MarkBuffers,
    type MarkRun,
} from "./mark-buffers.ts";

/** A start and a length along one dimension, mapped (a reversed map keeps the length positive). */
function span(
    axis: AxisTransform,
    start: number,
    length: number,
): readonly [number, number] {
    if (axis.straight) {
        const a = axis.pixel + axis.k * (start - axis.anchor);
        const size = Math.abs(axis.k) * length;
        return axis.k < 0 ? [a - size, size] : [a, size];
    }
    const a = axis.map(start);
    const b = axis.map(start + length);
    return [Math.min(a, b), Math.abs(b - a)];
}

const at = (axis: AxisTransform, value: number) =>
    axis.straight
        ? axis.pixel + axis.k * (value - axis.anchor)
        : axis.map(value);

function ringsOf(
    run: Extract<MarkRun, { kind: "polygon" }>,
    i: number,
    transform: ViewTransform,
): Float64Array[] {
    const rings: Float64Array[] = [];
    const first = run.markStart[i] as number;
    const last = run.markStart[i + 1] as number;
    for (let j = first; j < last; j++) {
        const from = run.ringStart[j] as number;
        const to = run.ringStart[j + 1] as number;
        const ring = new Float64Array((to - from) * 2);
        for (let v = from; v < to; v++) {
            ring[(v - from) * 2] = at(transform.x, run.xs[v] as number);
            ring[(v - from) * 2 + 1] = at(transform.y, run.ys[v] as number);
        }
        rings.push(ring);
    }
    return rings;
}

/** Mark `i` of a run's shape, in pixels. */
export function shapeAt(
    run: MarkRun,
    i: number,
    viewTransform: ViewTransform = identityTransform(),
): MarkShape {
    const c = columnAt;
    const transform = runTransform(viewTransform, run);
    const { x: tx, y: ty } = transform;
    switch (run.kind) {
        case "arc": {
            const factor = sizeFactor(transform);
            return {
                type: "arc",
                cx: at(tx, c(run.cx, i)),
                cy: at(ty, c(run.cy, i)),
                innerRadius: c(run.innerRadius, i) * factor,
                outerRadius: c(run.outerRadius, i) * factor,
                startAngle: c(run.startAngle, i),
                endAngle: c(run.endAngle, i),
            };
        }
        case "rect": {
            const [x, width] = span(tx, c(run.x, i), c(run.width, i));
            const [y, height] = span(ty, c(run.y, i), c(run.height, i));
            return { type: "rect", x, y, width, height };
        }
        case "circle":
            return {
                type: "circle",
                cx: at(tx, c(run.cx, i)),
                cy: at(ty, c(run.cy, i)),
                r: c(run.r, i),
            };
        case "polygon":
            return { type: "polygon", rings: ringsOf(run, i, transform) };
        case "polyline": {
            const from = run.markStart[i] as number;
            const to = run.markStart[i + 1] as number;
            const points = new Float64Array((to - from) * 2);
            for (let v = from; v < to; v++) {
                points[(v - from) * 2] = at(tx, run.xs[v] as number);
                points[(v - from) * 2 + 1] = at(ty, run.ys[v] as number);
            }
            return { type: "polyline", points, width: c(run.width, i) };
        }
        case "ribbon":
            return {
                type: "ribbon",
                x0: at(tx, c(run.x0, i)),
                y0: at(ty, c(run.y0, i)),
                x1: at(tx, c(run.x1, i)),
                y1: at(ty, c(run.y1, i)),
                thickness: c(run.thickness, i) * Math.abs(ty.k),
            };
        case "candle": {
            const [x, width] = span(tx, c(run.x, i), c(run.width, i));
            return {
                type: "candle",
                x,
                width,
                open: at(ty, c(run.open, i)),
                high: at(ty, c(run.high, i)),
                low: at(ty, c(run.low, i)),
                close: at(ty, c(run.close, i)),
                style: c(run.ohlc, i) === 1 ? "ohlc" : "candle",
            };
        }
        case "box": {
            const [x, width] = span(tx, c(run.x, i), c(run.width, i));
            return {
                type: "box",
                x,
                width,
                min: at(ty, c(run.min, i)),
                q1: at(ty, c(run.q1, i)),
                median: at(ty, c(run.median, i)),
                q3: at(ty, c(run.q3, i)),
                max: at(ty, c(run.max, i)),
            };
        }
    }
}

function fieldsAt(
    run: MarkRun,
    i: number,
): { readonly [name: string]: number } | undefined {
    if (!run.fields) return undefined;
    const fields: Record<string, number> = {};
    for (const name in run.fields) {
        fields[name] = columnAt(run.fields[name] as number, i);
    }
    return fields;
}

/** Mark `i` of a run as a `Mark` in pixels. */
export function materializeMark(
    buffers: MarkBuffers,
    run: MarkRun,
    i: number,
    transform: ViewTransform = identityTransform(),
): Mark {
    const part = columnAt(run.part, i);
    const y = run.yInPixels ? identityTransform().y : transform.y;
    const fields = fieldsAt(run, i);
    return {
        seriesId: buffers.seriesIds[columnAt(run.series, i)] as string,
        index: indexAt(run, i),
        shape: shapeAt(run, i, transform),
        x: at(transform.x, columnAt(run.anchorX, i)),
        y: at(y, columnAt(run.anchorY, i)),
        value: columnAt(run.value, i),
        ...(part > 0 ? { part: buffers.parts[part - 1] as string } : {}),
        ...(run.depth !== undefined ? { depth: columnAt(run.depth, i) } : {}),
        ...(run.tone !== undefined ? { tone: columnAt(run.tone, i) } : {}),
        ...(fields ? { fields } : {}),
    };
}

/** A mark read in place: `Mark`'s fields over the buffers, moved with `at` (its shape on demand). */
export interface MarkCursor extends Mark {
    at(run: MarkRun, i: number): MarkCursor;
}

/**
 * One reusable object that reads a mark's values where they are: what a painter hands the app's
 * style function for every mark without making a `Mark` per mark. Its `shape` and `fields` are
 * made when read.
 */
export function createMarkCursor(
    buffers: MarkBuffers,
    transform: ViewTransform = identityTransform(),
): MarkCursor {
    let run = buffers.runs[0] as MarkRun;
    let i = 0;
    const cursor = {
        at(nextRun: MarkRun, nextI: number) {
            run = nextRun;
            i = nextI;
            return cursor as MarkCursor;
        },
        get seriesId() {
            return buffers.seriesIds[columnAt(run.series, i)] as string;
        },
        get index() {
            return indexAt(run, i);
        },
        get shape() {
            return shapeAt(run, i, transform);
        },
        get x() {
            return at(transform.x, columnAt(run.anchorX, i));
        },
        get y() {
            return at(
                run.yInPixels ? identityTransform().y : transform.y,
                columnAt(run.anchorY, i),
            );
        },
        get value() {
            return columnAt(run.value, i);
        },
        get part() {
            const part = columnAt(run.part, i);
            return part > 0 ? buffers.parts[part - 1] : undefined;
        },
        get depth() {
            return run.depth === undefined ? undefined : columnAt(run.depth, i);
        },
        get tone() {
            return run.tone === undefined ? undefined : columnAt(run.tone, i);
        },
        get fields() {
            return fieldsAt(run, i);
        },
    };
    return cursor as MarkCursor;
}

/** A shape in a layout's space mapped to pixels (a buffer layout's guide), as `shapeAt` maps a mark. */
export function mapShape(
    shape: MarkShape,
    transform: ViewTransform,
): MarkShape {
    const { x: tx, y: ty } = transform;
    const points = (values: Float64Array) => {
        const out = new Float64Array(values.length);
        for (let i = 0; i + 1 < values.length; i += 2) {
            out[i] = at(tx, values[i] as number);
            out[i + 1] = at(ty, values[i + 1] as number);
        }
        return out;
    };
    switch (shape.type) {
        case "arc": {
            const factor = sizeFactor(transform);
            return {
                ...shape,
                cx: at(tx, shape.cx),
                cy: at(ty, shape.cy),
                innerRadius: shape.innerRadius * factor,
                outerRadius: shape.outerRadius * factor,
            };
        }
        case "rect": {
            const [x, width] = span(tx, shape.x, shape.width);
            const [y, height] = span(ty, shape.y, shape.height);
            return { type: "rect", x, y, width, height };
        }
        case "circle":
            return { ...shape, cx: at(tx, shape.cx), cy: at(ty, shape.cy) };
        case "polygon":
            return { type: "polygon", rings: shape.rings.map(points) };
        case "polyline":
            return { ...shape, points: points(shape.points) };
        case "ribbon":
            return {
                ...shape,
                x0: at(tx, shape.x0),
                y0: at(ty, shape.y0),
                x1: at(tx, shape.x1),
                y1: at(ty, shape.y1),
                thickness: shape.thickness * Math.abs(ty.k),
            };
        case "candle":
        case "box": {
            const [x, width] = span(tx, shape.x, shape.width);
            if (shape.type === "candle")
                return {
                    ...shape,
                    x,
                    width,
                    open: at(ty, shape.open),
                    high: at(ty, shape.high),
                    low: at(ty, shape.low),
                    close: at(ty, shape.close),
                };
            return {
                ...shape,
                x,
                width,
                min: at(ty, shape.min),
                q1: at(ty, shape.q1),
                median: at(ty, shape.median),
                q3: at(ty, shape.q3),
                max: at(ty, shape.max),
            };
        }
    }
}
