// Token mode: a canvas mark's look comes from CSS custom properties on the canvas element, so the
// app styles a canvas chart from its theme the way it styles SVG parts, with no class name the
// core knows of (AGENTS.md rule 2). Read once per theme change and cached by the painter, never per
// frame.
import type { TokenSource } from "./canvas-host.ts";

export type PointShape = "square" | "circle";

/** One series' look on the canvas. */
export interface SeriesTokens {
    /** any CSS colour the canvas accepts; default: the canvas element's `color` */
    readonly color: string;
    /** a line's (and an area's edge) width in CSS pixels; default 1 */
    readonly lineWidth: number;
    /** a scatter point's side or diameter in CSS pixels; default 2 */
    readonly pointSize: number;
    readonly pointShape: PointShape;
    /** an area's fill opacity, 0–1; default 0.15 */
    readonly areaOpacity: number;
}

/** Every token the painter reads, resolved. */
export interface ChartTokens {
    readonly series: { readonly [seriesId: string]: SeriesTokens };
    /** a series' opacity while points of other series are selected and none of its own; default 1 */
    readonly unselectedOpacity: number;
}

/**
 * A series' tokens are `--chart-series-<id>-<token>`, falling back to the chart-wide
 * `--chart-<token>`: `color`, `line-width`, `point-size`, `point-shape`, `area-opacity`. A series id
 * is used as it is in the property name; characters a custom property name cannot hold become `_`.
 */
export const TOKEN_NAMES = {
    series: (seriesId: string, token: string) =>
        `--chart-series-${seriesId.replace(/[^\w-]/g, "_")}-${token}`,
    chart: (token: string) => `--chart-${token}`,
} as const;

function numberOr(value: string, fallback: number): number {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}

/** Reads the tokens of these series from a computed style (the canvas element's). */
export function readChartTokens(
    style: TokenSource,
    seriesIds: readonly string[],
): ChartTokens {
    const read = (name: string) => style.getPropertyValue(name).trim();
    const chart = (token: string) => read(TOKEN_NAMES.chart(token));
    const defaults = {
        color: chart("color") || read("color") || "#000",
        lineWidth: numberOr(chart("line-width"), 1),
        pointSize: numberOr(chart("point-size"), 2),
        pointShape: chart("point-shape"),
        areaOpacity: numberOr(chart("area-opacity"), 0.15),
    };
    const series: Record<string, SeriesTokens> = {};
    for (const seriesId of seriesIds) {
        const own = (token: string) =>
            read(TOKEN_NAMES.series(seriesId, token));
        const shape = own("point-shape") || defaults.pointShape;
        series[seriesId] = Object.freeze({
            color: own("color") || defaults.color,
            lineWidth: numberOr(own("line-width"), defaults.lineWidth),
            pointSize: numberOr(own("point-size"), defaults.pointSize),
            pointShape: shape === "circle" ? "circle" : "square",
            areaOpacity: numberOr(own("area-opacity"), defaults.areaOpacity),
        });
    }
    return Object.freeze({
        series: Object.freeze(series),
        unselectedOpacity: Math.min(
            1,
            Math.max(0, numberOr(chart("unselected-opacity"), 1)),
        ),
    });
}
