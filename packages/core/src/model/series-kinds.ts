// The series kinds, as values: the schema's enum and the rule that a cartesian kind names its
// two axes while a layout's kind names none (docs/decisions.md, 41).
import type {
    CartesianSeriesKind,
    LayoutSeriesKind,
    SeriesKind,
} from "./chart-types.ts";

export const CARTESIAN_SERIES_KINDS: readonly CartesianSeriesKind[] =
    Object.freeze([
        "line",
        "area",
        "scatter",
        "bar",
        "histogram",
        "box",
        "violin",
        "candlestick",
        "ohlc",
        "heatmap",
    ]);

export const LAYOUT_SERIES_KINDS: readonly LayoutSeriesKind[] = Object.freeze([
    "pie",
    "radar",
    "gauge",
    "polar-bar",
    "treemap",
    "sunburst",
    "icicle",
    "node",
    "link",
    "calendar",
    "region",
    "geo-point",
    "scatter-3d",
    "surface",
]);

const CARTESIAN = new Set<string>(CARTESIAN_SERIES_KINDS);

/** Whether a series kind is drawn on two cartesian axes. */
export function isCartesianKind(kind: SeriesKind): kind is CartesianSeriesKind {
    return CARTESIAN.has(kind);
}
