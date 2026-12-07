// A builder of mark buffers: how a layout writes its marks into typed arrays without making an
// object per mark. A mark starts with its identity, anchor and value (`mark`), then its shape
// (`circle`, `rect`, ...): `builder.mark("sales", 3, x, y, value).rect(x0, y0, width, height)`.
// Consecutive marks of one kind with the same optional values (depth, tone, field names) share a
// run; the columns grow by doubling and are trimmed by `finish`. `marksToBuffers` turns an array
// of marks into buffers with it (the families not moved to buffers yet, Epic H).

import type { Mark, MarkShape } from "./mark.ts";
import type { Column, MarkBuffers, MarkKind, MarkRun } from "./mark-buffers.ts";

/** A mark's optional values. */
export interface MarkExtras {
    readonly part?: string;
    readonly depth?: number;
    readonly tone?: number;
    readonly fields?: { readonly [name: string]: number };
    /** the mark's y values are pixels (`MarkRun.yInPixels`): a run of its own */
    readonly yInPixels?: boolean;
}

export interface MarkBuffersBuilder {
    /** starts a mark: its series, data index, anchor (layout units) and value; its shape follows */
    mark(
        seriesId: string,
        index: number,
        x: number,
        y: number,
        value: number,
        extras?: MarkExtras,
    ): MarkShapeWriter;
    /** the buffers of every mark written (the builder can be used again) */
    finish(): MarkBuffers;
}

/** The shape of the mark just started (exactly one call). */
export interface MarkShapeWriter {
    arc(
        cx: number,
        cy: number,
        innerRadius: number,
        outerRadius: number,
        startAngle: number,
        endAngle: number,
    ): void;
    rect(x: number, y: number, width: number, height: number): void;
    circle(cx: number, cy: number, r: number): void;
    /** closed rings `[x0, y0, ...]`, filled even-odd */
    polygon(rings: readonly ArrayLike<number>[]): void;
    /** an open polyline `[x0, y0, ...]` of a width in pixels */
    polyline(points: ArrayLike<number>, width: number): void;
    ribbon(
        x0: number,
        y0: number,
        x1: number,
        y1: number,
        thickness: number,
    ): void;
    candle(
        x: number,
        width: number,
        open: number,
        high: number,
        low: number,
        close: number,
        style: "candle" | "ohlc",
    ): void;
    box(
        x: number,
        width: number,
        min: number,
        q1: number,
        median: number,
        q3: number,
        max: number,
    ): void;
    /** a `MarkShape` as it is */
    shape(shape: MarkShape): void;
}

/** A growable column of numbers (allocated on the first value). */
class Grow {
    data: Float64Array;
    length = 0;
    constructor(capacity = 0) {
        this.data = new Float64Array(capacity);
    }
    push(value: number) {
        if (this.length === this.data.length) {
            // small first: a run of one mark (marks of alternating kinds) stays cheap
            const next = new Float64Array(Math.max(8, this.data.length * 2));
            next.set(this.data);
            this.data = next;
        }
        this.data[this.length++] = value;
    }
    take(): Float64Array {
        return this.data.slice(0, this.length);
    }
}

class GrowIndex {
    data: Uint32Array;
    length = 0;
    constructor(capacity = 0) {
        this.data = new Uint32Array(capacity);
    }
    push(value: number) {
        if (this.length === this.data.length) {
            // small first: a run of one mark (marks of alternating kinds) stays cheap
            const next = new Uint32Array(Math.max(8, this.data.length * 2));
            next.set(this.data);
            this.data = next;
        }
        this.data[this.length++] = value;
    }
    take(): Uint32Array {
        return this.data.slice(0, this.length);
    }
}

const GEOMETRY: { readonly [kind in MarkKind]: readonly string[] } = {
    arc: ["cx", "cy", "innerRadius", "outerRadius", "startAngle", "endAngle"],
    rect: ["x", "y", "width", "height"],
    circle: ["cx", "cy", "r"],
    polygon: [],
    polyline: ["width"],
    ribbon: ["x0", "y0", "x1", "y1", "thickness"],
    candle: ["x", "width", "open", "high", "low", "close", "ohlc"],
    box: ["x", "width", "min", "q1", "median", "q3", "max"],
};

interface OpenRun {
    readonly kind: MarkKind;
    readonly signature: string;
    readonly fieldNames: readonly string[];
    readonly hasDepth: boolean;
    readonly hasTone: boolean;
    readonly yInPixels: boolean;
    readonly columns: Map<string, Grow>;
    readonly xs: Grow;
    readonly ys: Grow;
    readonly ringStart: GrowIndex;
    readonly markStart: GrowIndex;
    length: number;
}

const signatureOf = (kind: MarkKind, extras: MarkExtras | undefined) =>
    `${kind}|${extras?.depth !== undefined ? "d" : ""}${extras?.tone !== undefined ? "t" : ""}${extras?.yInPixels ? "p" : ""}|${
        extras?.fields ? Object.keys(extras.fields).join("\u0000") : ""
    }`;

/** A builder of mark buffers. */
export function createMarkBuffersBuilder(): MarkBuffersBuilder {
    let runs: MarkRun[] = [];
    let seriesIds: string[] = [];
    let seriesOf = new Map<string, number>();
    let parts: string[] = [];
    let partOf = new Map<string, number>();
    let count = 0;
    let open: OpenRun | undefined;
    // the mark being written
    let pending:
        | {
              series: number;
              index: number;
              x: number;
              y: number;
              value: number;
              extras: MarkExtras | undefined;
          }
        | undefined;

    const close = () => {
        if (!open || open.length === 0) {
            open = undefined;
            return;
        }
        const take = (name: string): Column =>
            (open as OpenRun).columns.get(name)?.take() ?? 0;
        const base = {
            length: open.length,
            series: take("series"),
            index: take("index"),
            anchorX: take("anchorX"),
            anchorY: take("anchorY"),
            value: take("value"),
            part: take("part"),
            ...(open.hasDepth ? { depth: take("depth") } : {}),
            ...(open.hasTone ? { tone: take("tone") } : {}),
            ...(open.yInPixels ? { yInPixels: true } : {}),
            ...(open.fieldNames.length > 0
                ? {
                      fields: Object.fromEntries(
                          open.fieldNames.map((name) => [
                              name,
                              take(`field:${name}`),
                          ]),
                      ),
                  }
                : {}),
        };
        const geometry = Object.fromEntries(
            GEOMETRY[open.kind].map((name) => [name, take(name)]),
        );
        let run: MarkRun;
        if (open.kind === "polygon") {
            run = {
                ...base,
                kind: "polygon",
                xs: open.xs.take(),
                ys: open.ys.take(),
                ringStart: open.ringStart.take(),
                markStart: open.markStart.take(),
            };
        } else if (open.kind === "polyline") {
            run = {
                ...base,
                kind: "polyline",
                xs: open.xs.take(),
                ys: open.ys.take(),
                markStart: open.markStart.take(),
                width: geometry.width as Column,
            };
        } else {
            run = { ...base, ...geometry, kind: open.kind } as MarkRun;
        }
        runs.push(Object.freeze(run));
        open = undefined;
    };

    const begin = (kind: MarkKind): OpenRun => {
        const extras = pending?.extras;
        const signature = signatureOf(kind, extras);
        if (open && open.signature === signature) return open;
        close();
        const fieldNames = extras?.fields ? Object.keys(extras.fields) : [];
        const names = [
            "series",
            "index",
            "anchorX",
            "anchorY",
            "value",
            "part",
            ...(extras?.depth !== undefined ? ["depth"] : []),
            ...(extras?.tone !== undefined ? ["tone"] : []),
            ...fieldNames.map((name) => `field:${name}`),
            ...GEOMETRY[kind],
        ];
        const xs = new Grow();
        const ys = new Grow();
        const ringStart = new GrowIndex();
        const markStart = new GrowIndex();
        if (kind === "polygon") ringStart.push(0);
        if (kind === "polygon" || kind === "polyline") markStart.push(0);
        open = {
            kind,
            signature,
            fieldNames,
            hasDepth: extras?.depth !== undefined,
            hasTone: extras?.tone !== undefined,
            yInPixels: extras?.yInPixels === true,
            columns: new Map(names.map((name) => [name, new Grow()])),
            xs,
            ys,
            ringStart,
            markStart,
            length: 0,
        };
        return open;
    };

    /** writes the pending mark's common columns, then its geometry */
    const write = (kind: MarkKind, values: readonly number[]): OpenRun => {
        const mark = pending;
        if (!mark) throw new Error("A shape needs a mark first (`mark(...)`)");
        const run = begin(kind);
        const columns = run.columns;
        const put = (name: string, value: number) =>
            (columns.get(name) as Grow).push(value);
        put("series", mark.series);
        put("index", mark.index);
        put("anchorX", mark.x);
        put("anchorY", mark.y);
        put("value", mark.value);
        const part = mark.extras?.part;
        let partIndex = 0;
        if (part !== undefined) {
            let known = partOf.get(part);
            if (known === undefined) {
                known = parts.length;
                parts.push(part);
                partOf.set(part, known);
            }
            partIndex = known + 1;
        }
        put("part", partIndex);
        if (run.hasDepth) put("depth", mark.extras?.depth as number);
        if (run.hasTone) put("tone", mark.extras?.tone as number);
        for (const name of run.fieldNames) {
            put(`field:${name}`, mark.extras?.fields?.[name] as number);
        }
        const geometry = GEOMETRY[kind];
        for (let g = 0; g < geometry.length; g++) {
            put(geometry[g] as string, values[g] as number);
        }
        run.length += 1;
        count += 1;
        pending = undefined;
        return run;
    };

    const writer: MarkShapeWriter = {
        arc(cx, cy, innerRadius, outerRadius, startAngle, endAngle) {
            write("arc", [
                cx,
                cy,
                innerRadius,
                outerRadius,
                startAngle,
                endAngle,
            ]);
        },
        rect(x, y, width, height) {
            write("rect", [x, y, width, height]);
        },
        circle(cx, cy, r) {
            write("circle", [cx, cy, r]);
        },
        polygon(rings) {
            const run = write("polygon", []);
            for (const ring of rings) {
                for (let i = 0; i + 1 < ring.length; i += 2) {
                    run.xs.push(ring[i] as number);
                    run.ys.push(ring[i + 1] as number);
                }
                run.ringStart.push(run.xs.length);
            }
            run.markStart.push(run.ringStart.length - 1);
        },
        polyline(points, width) {
            const run = write("polyline", [width]);
            for (let i = 0; i + 1 < points.length; i += 2) {
                run.xs.push(points[i] as number);
                run.ys.push(points[i + 1] as number);
            }
            run.markStart.push(run.xs.length);
        },
        ribbon(x0, y0, x1, y1, thickness) {
            write("ribbon", [x0, y0, x1, y1, thickness]);
        },
        candle(x, width, open, high, low, close, style) {
            write("candle", [
                x,
                width,
                open,
                high,
                low,
                close,
                style === "ohlc" ? 1 : 0,
            ]);
        },
        box(x, width, min, q1, median, q3, max) {
            write("box", [x, width, min, q1, median, q3, max]);
        },
        shape(shape) {
            switch (shape.type) {
                case "arc":
                    return writer.arc(
                        shape.cx,
                        shape.cy,
                        shape.innerRadius,
                        shape.outerRadius,
                        shape.startAngle,
                        shape.endAngle,
                    );
                case "rect":
                    return writer.rect(
                        shape.x,
                        shape.y,
                        shape.width,
                        shape.height,
                    );
                case "circle":
                    return writer.circle(shape.cx, shape.cy, shape.r);
                case "polygon":
                    return writer.polygon(shape.rings);
                case "polyline":
                    return writer.polyline(shape.points, shape.width);
                case "ribbon":
                    return writer.ribbon(
                        shape.x0,
                        shape.y0,
                        shape.x1,
                        shape.y1,
                        shape.thickness,
                    );
                case "candle":
                    return writer.candle(
                        shape.x,
                        shape.width,
                        shape.open,
                        shape.high,
                        shape.low,
                        shape.close,
                        shape.style,
                    );
                case "box":
                    return writer.box(
                        shape.x,
                        shape.width,
                        shape.min,
                        shape.q1,
                        shape.median,
                        shape.q3,
                        shape.max,
                    );
            }
        },
    };

    return {
        mark(seriesId, index, x, y, value, extras) {
            let series = seriesOf.get(seriesId);
            if (series === undefined) {
                series = seriesIds.length;
                seriesIds.push(seriesId);
                seriesOf.set(seriesId, series);
            }
            pending = { series, index, x, y, value, extras };
            return writer;
        },
        finish() {
            close();
            const buffers: MarkBuffers = Object.freeze({
                runs: Object.freeze(runs),
                seriesIds: Object.freeze(seriesIds),
                parts: Object.freeze(parts),
                count,
            });
            runs = [];
            seriesIds = [];
            seriesOf = new Map();
            parts = [];
            partOf = new Map();
            count = 0;
            pending = undefined;
            return buffers;
        },
    };
}

/** An array of marks as buffers (in the marks' own pixels: the identity transform draws them). */
export function marksToBuffers(marks: readonly Mark[]): MarkBuffers {
    const builder = createMarkBuffersBuilder();
    for (const mark of marks) {
        const extras =
            mark.part !== undefined ||
            mark.depth !== undefined ||
            mark.tone !== undefined ||
            mark.fields !== undefined
                ? mark
                : undefined;
        builder
            .mark(mark.seriesId, mark.index, mark.x, mark.y, mark.value, extras)
            .shape(mark.shape);
    }
    return builder.finish();
}
