import type { Range } from "../scale/range.ts";

/** The marks of a series drawn on two cartesian axes (it names both). */
export type CartesianSeriesKind =
    | "line"
    | "area"
    | "scatter"
    | "bar"
    | "histogram"
    | "box"
    | "violin"
    | "candlestick"
    | "ohlc"
    | "heatmap";

/**
 * The marks of a series a layout places (a coordinate system other than two axes, or an
 * algorithm over the data): polar, hierarchy, flow and network, calendar, geographic and 3D.
 * Such a series names no axes.
 */
export type LayoutSeriesKind =
    | "pie"
    | "radar"
    | "gauge"
    | "polar-bar"
    | "treemap"
    | "sunburst"
    | "icicle"
    | "node"
    | "link"
    | "calendar"
    | "region"
    | "geo-point"
    | "scatter-3d"
    | "surface";

/** The marks a series draws. */
export type SeriesKind = CartesianSeriesKind | LayoutSeriesKind;

/** How an axis maps its values. */
export type ScaleKind = "linear" | "time" | "band" | "log";

/**
 * A series: what it is and which axes it uses. Its values live in the data store, not here. A
 * series a layout places (`LayoutSeriesKind`) has no axes: its axis ids are empty.
 */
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

/** A graph node the app pinned (or is dragging): its position in the layout's own space. */
export interface PinnedNode extends PointRef {
    readonly x: number;
    readonly y: number;
}

/**
 * An orbit camera around a target (3D): angles in radians, `yaw` around the vertical axis,
 * `pitch` above the horizon, `distance` from the target in the scene's units.
 */
export interface Camera {
    readonly yaw: number;
    readonly pitch: number;
    readonly distance: number;
    readonly target: readonly [number, number, number];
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
    /** polar: the slices pulled out of their pie (`slice.explode`); absent: none */
    readonly exploded?: readonly PointRef[];
    /** hierarchy: the node shown as the root (`hierarchy.drill`); absent or null: the whole tree */
    readonly drill?: PointRef | null;
    /** network: the nodes pinned to a position (`node.pin`); absent: none */
    readonly pinned?: readonly PinnedNode[];
    /** 3D: the orbit camera (`camera.*`); absent: the layout's default view */
    readonly camera?: Camera;
}

/** The document a model loads (`version: 1`); every field but the axes and series is optional. */
export interface ChartDocument {
    readonly version: 1;
    readonly axes: readonly (Omit<AxisDescriptor, "id"> & {
        readonly id?: string;
    })[];
    readonly series: readonly (Omit<
        SeriesDescriptor,
        "id" | "hidden" | "xAxisId" | "yAxisId"
    > & {
        readonly id?: string;
        readonly hidden?: boolean;
        /** required for a cartesian kind; a layout's kind names none */
        readonly xAxisId?: string;
        readonly yAxisId?: string;
    })[];
    readonly viewport?: Viewport;
    readonly brush?: Brush | null;
    readonly selection?: readonly PointRef[];
    readonly focusedPoint?: PointRef | null;
    readonly exploded?: readonly PointRef[];
    readonly drill?: PointRef | null;
    readonly pinned?: readonly PinnedNode[];
    readonly camera?: Camera;
}
