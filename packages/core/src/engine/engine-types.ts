import type { ViewTransform } from "../coord/view-transform.ts";
import type { BarRect } from "../geometry/bar-rects.ts";
import type { Direction } from "../geometry/inline-range.ts";
import type { BufferView } from "../marks/create-buffer-view.ts";
import type { MarkBuffers } from "../marks/mark-buffers.ts";
import type { SeriesKind } from "../model/chart-types.ts";
import type { BandScale } from "../scale/create-band-scale.ts";
import type { LinearScale } from "../scale/create-linear-scale.ts";
import type { LogScale } from "../scale/create-log-scale.ts";
import type { TimeScale } from "../scale/create-time-scale.ts";
import type { Range } from "../scale/range.ts";
import type { TimeInterval } from "../tick/time-ticks.ts";

/** Space kept around the plot for the axes, in pixels; sides are logical. */
export interface Insets {
    readonly top: number;
    readonly bottom: number;
    readonly start: number;
    readonly end: number;
}

/** The plot area inside the measured element, in its pixels (physical: x from the left). */
export interface PlotRect {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

/** A tick: its value (an instant, a number, or a band's index) and its pixel along the axis. */
export interface Tick {
    readonly value: number;
    readonly position: number;
}

export type AxisScale = LinearScale | TimeScale | BandScale | LogScale;

/** An axis as drawn now. */
export interface AxisView {
    readonly axisId: string;
    readonly dimension: "x" | "y";
    readonly scale: AxisScale;
    /** the shown domain (a band axis: `[0, categories]`) */
    readonly domain: Range;
    readonly zoomed: boolean;
    readonly ticks: readonly Tick[];
    /** a time axis' tick interval (the app picks its format from it) */
    readonly interval?: TimeInterval;
}

/** A visible series as drawn now: its downsampled geometry, for any renderer. */
export interface SeriesView {
    readonly seriesId: string;
    readonly kind: SeriesKind;
    readonly xAxisId: string;
    readonly yAxisId: string;
    /** the drawn points' pixels, interleaved `[x0, y0, ...]` (a canvas draws these) */
    readonly points: Float32Array;
    readonly length: number;
    /** the data index of the first drawn point */
    readonly start: number;
    /** whether points were dropped: when not, drawn point `i` is data point `start + i` */
    readonly downsampled: boolean;
    /** SVG path data: the line, or the area down to zero; empty for scatter and bars */
    readonly path: string;
    /** SVG path data of the line through the points (an area's top edge); empty for scatter and bars */
    readonly line: string;
    /** a bar series' rectangles */
    readonly bars: readonly BarRect[];
    /**
     * the series' marks on the render pipeline (Epic G): a scatter's points and a line's or an
     * area's vertices in data space (the data store's own arrays), a bar series' rectangles in
     * pixels; what the painters draw through `transform`
     */
    readonly buffers: MarkBuffers;
    /** the buffers' space to pixels: the series' axes (the identity for bars) */
    readonly transform: ViewTransform;
}

/** Everything a renderer needs, computed by the engine: no pixel is decided by a renderer. */
export interface ChartView {
    readonly width: number;
    readonly height: number;
    readonly plot: PlotRect;
    readonly direction: Direction;
    readonly axes: readonly AxisView[];
    readonly axisBy: { readonly [axisId: string]: AxisView };
    readonly series: readonly SeriesView[];
    /** the marks of the engine's layout (polar, hierarchy, ...), when it has one */
    readonly layout?: BufferView;
}

/** The point under the pointer. */
export interface HoverTarget {
    readonly seriesId: string;
    readonly index: number;
    /** its values */
    readonly x: number;
    readonly y: number;
    /** its pixels */
    readonly px: number;
    readonly py: number;
}

/** The pointer over the plot (engine view state, not a command): position and target. */
export interface Hover {
    readonly x: number;
    readonly y: number;
    readonly target: HoverTarget | null;
}

/** What the last view computation cost (a report for the perf harness, never a gate). */
export interface ViewStats {
    readonly computeMs: number;
    /** series whose geometry was recomputed (the others were reused) */
    readonly recomputedSeries: number;
    /** how many views were computed so far */
    readonly computations: number;
    /**
     * layouts run so far (Epic G): series buffers made, and a family layout's marks or buffers
     * placed; a viewport step runs none on the pipeline (a report and a test)
     */
    readonly layoutRuns: number;
}

/** The point with the keyboard focus, with its values and pixels. */
export interface FocusTarget {
    readonly seriesId: string;
    readonly index: number;
    readonly x: number;
    readonly y: number;
    readonly px: number;
    readonly py: number;
    /** its pixels are inside the plot */
    readonly inPlot: boolean;
}

/**
 * What changed in the engine: the view, the hover, a gesture starting or ending, the plot's DOM
 * focus, or a new announcement.
 */
export type EngineChange =
    | "view"
    | "hover"
    | "gesture"
    | "focus"
    | "announcement";
