// Mark buffers (Epic G, #38): what a layout hands the pipeline instead of an array of `Mark`
// objects. The marks are runs in drawing order; a run holds marks of one shape kind as a struct of
// typed arrays (a column per field), in the layout's own space, so a pan or a zoom is a view
// transform (`coord/view-transform.ts`) and never a new layout. Each mark keeps its identity (its
// series and data index) and the values a tooltip, a colour scale or the app's style read; a
// `Mark` object is made only on demand (`materializeMark`). A column is a typed array, or one
// number for every mark of the run (a cartesian series' radius, its implicit indexes), so a big
// series' run can point at the data store's own arrays without copying them.
//
// Sizes: a circle's radius and a polyline's width are pixels (a point stays a point when zoomed);
// every other length is in layout units and scales with the transform.

/** A column: a value per mark, or one value for every mark of the run. */
export type Column = Float64Array | Float32Array | Int32Array | number;

/** The shape kinds of `marks/mark.ts`, one run kind each. */
export type MarkKind =
    | "arc"
    | "rect"
    | "circle"
    | "polygon"
    | "polyline"
    | "ribbon"
    | "candle"
    | "box";

/** What every run carries beside its geometry. */
interface RunBase {
    readonly length: number;
    /** each mark's series, an index into `MarkBuffers.seriesIds` */
    readonly series: Column;
    /** each mark's data index; a number: the first mark's, the others following it */
    readonly index: Column;
    /** each mark's anchor (focus, tooltip), in layout units */
    readonly anchorX: Column;
    readonly anchorY: Column;
    readonly value: Column;
    /** each mark's part, an index into `MarkBuffers.parts` plus one (0: none) */
    readonly part: Column;
    /** absent: no mark of the run has one */
    readonly depth?: Column;
    readonly tone?: Column;
    /** more values by name; every mark of the run has every one */
    readonly fields?: { readonly [name: string]: Column };
    /**
     * the run's y columns are pixels: only x follows the view transform (a volume pane under a
     * price axis that follows the zoom). Such a run is drawn, never hit: its marks stand for the
     * points of other marks (a candle's volume bar).
     */
    readonly yInPixels?: boolean;
}

export interface ArcRun extends RunBase {
    readonly kind: "arc";
    readonly cx: Column;
    readonly cy: Column;
    readonly innerRadius: Column;
    readonly outerRadius: Column;
    readonly startAngle: Column;
    readonly endAngle: Column;
}

export interface RectRun extends RunBase {
    readonly kind: "rect";
    readonly x: Column;
    readonly y: Column;
    readonly width: Column;
    readonly height: Column;
}

export interface CircleRun extends RunBase {
    readonly kind: "circle";
    readonly cx: Column;
    readonly cy: Column;
    /** pixels */
    readonly r: Column;
}

export interface PolygonRun extends RunBase {
    readonly kind: "polygon";
    /** every ring's vertices, one after the other */
    readonly xs: Float64Array;
    readonly ys: Float64Array;
    /** ring `j` is vertices `ringStart[j]` to `ringStart[j + 1]` */
    readonly ringStart: Uint32Array;
    /** mark `i` is rings `markStart[i]` to `markStart[i + 1]` */
    readonly markStart: Uint32Array;
}

export interface PolylineRun extends RunBase {
    readonly kind: "polyline";
    readonly xs: Float64Array | Float32Array;
    readonly ys: Float64Array | Float32Array;
    /** mark `i` is vertices `markStart[i]` to `markStart[i + 1]` */
    readonly markStart: Uint32Array;
    /** pixels */
    readonly width: Column;
}

export interface RibbonRun extends RunBase {
    readonly kind: "ribbon";
    readonly x0: Column;
    readonly y0: Column;
    readonly x1: Column;
    readonly y1: Column;
    readonly thickness: Column;
}

export interface CandleRun extends RunBase {
    readonly kind: "candle";
    readonly x: Column;
    readonly width: Column;
    readonly open: Column;
    readonly high: Column;
    readonly low: Column;
    readonly close: Column;
    /** 0: a candle (a body), 1: an OHLC bar (ticks) */
    readonly ohlc: Column;
}

export interface BoxRun extends RunBase {
    readonly kind: "box";
    readonly x: Column;
    readonly width: Column;
    readonly min: Column;
    readonly q1: Column;
    readonly median: Column;
    readonly q3: Column;
    readonly max: Column;
}

export type MarkRun =
    | ArcRun
    | RectRun
    | CircleRun
    | PolygonRun
    | PolylineRun
    | RibbonRun
    | CandleRun
    | BoxRun;

/** A layout's marks as buffers. */
export interface MarkBuffers {
    /** the runs, in drawing order (the last is on top) */
    readonly runs: readonly MarkRun[];
    readonly seriesIds: readonly string[];
    readonly parts: readonly string[];
    /** the marks of every run */
    readonly count: number;
}

/** A column's value for mark `i`. */
export function columnAt(column: Column, i: number): number {
    return typeof column === "number" ? column : (column[i] as number);
}

/** A run's data index of mark `i`. */
export function indexAt(run: MarkRun, i: number): number {
    return typeof run.index === "number"
        ? run.index + i
        : (run.index[i] as number);
}

/** The marks before each run, and the total: a mark's place in drawing order is `offset + i`. */
export function runOffsets(buffers: MarkBuffers): Uint32Array {
    const offsets = new Uint32Array(buffers.runs.length + 1);
    for (let r = 0; r < buffers.runs.length; r++) {
        offsets[r + 1] =
            (offsets[r] as number) + (buffers.runs[r] as MarkRun).length;
    }
    return offsets;
}

const EMPTY: MarkBuffers = Object.freeze({
    runs: Object.freeze([]),
    seriesIds: Object.freeze([]),
    parts: Object.freeze([]),
    count: 0,
});

/** Buffers with no mark. */
export function emptyMarkBuffers(): MarkBuffers {
    return EMPTY;
}
