import type { Range } from "../scale/range.ts";

/** The marks a series draws. */
export type SeriesKind = "line" | "area" | "scatter" | "bar";

/** How an axis maps its values. */
export type ScaleKind = "linear" | "time" | "band";

/** A series: what it is and which axes it uses. Its values live in the data store, not here. */
export interface SeriesDescriptor {
    readonly id: string;
    readonly kind: SeriesKind;
    readonly xAxisId: string;
    readonly yAxisId: string;
    readonly hidden: boolean;
}

/** An axis: its dimension, its scale and the bounds zooming and panning stay within. */
export interface AxisDescriptor {
    readonly id: string;
    readonly dimension: "x" | "y";
    readonly scale: ScaleKind;
    /** the full domain; when absent, the data's extent on this axis */
    readonly extent?: Range;
    /** the smallest zoomed span (default: a millionth of the extent) */
    readonly minSpan?: number;
    /** widen the unzoomed domain to tick steps */
    readonly nice?: boolean;
    /** a time axis' zone: `"UTC"` (default), an IANA name, or `"local"` */
    readonly timeZone?: string;
    /** a band axis' categories */
    readonly categories?: readonly string[];
    /** a band axis' bars: side by side (default) or stacked */
    readonly barMode?: "grouped" | "stacked";
}

/** A point of a series: its index in the series' data. */
export interface PointRef {
    readonly seriesId: string;
    readonly index: number;
}

/** The zoomed domains, by axis id; an axis that is not zoomed is absent. */
export interface Viewport {
    readonly [axisId: string]: Range;
}

/** A brushed range on an axis. */
export interface Brush {
    readonly axisId: string;
    readonly range: Range;
}

/** The model's state: plain, frozen, JSON-shaped. */
export interface ChartState {
    readonly version: 1;
    readonly axes: readonly AxisDescriptor[];
    readonly series: readonly SeriesDescriptor[];
    readonly viewport: Viewport;
    readonly brush: Brush | null;
    readonly selection: readonly PointRef[];
    readonly focusedPoint: PointRef | null;
}

/** The document a model loads (`version: 1`); every field but the axes and series is optional. */
export interface ChartDocument {
    readonly version: 1;
    readonly axes: readonly (Omit<AxisDescriptor, "id"> & {
        readonly id?: string;
    })[];
    readonly series: readonly (Omit<SeriesDescriptor, "id" | "hidden"> & {
        readonly id?: string;
        readonly hidden?: boolean;
    })[];
    readonly viewport?: Viewport;
    readonly brush?: Brush | null;
    readonly selection?: readonly PointRef[];
    readonly focusedPoint?: PointRef | null;
}
