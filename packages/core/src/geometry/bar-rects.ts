import type { BandScale } from "../scale/create-band-scale.ts";
import type { PixelMap } from "./project-points.ts";

/** One bar: a category's value of one series, as a rectangle in pixels. */
export interface BarRect {
    readonly seriesId: string;
    /** the category's index */
    readonly index: number;
    readonly value: number;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

export interface BarSeries {
    readonly seriesId: string;
    /** one value per category of the band scale; `NaN` draws no bar */
    readonly values: ArrayLike<number>;
}

export interface BarRectsOptions {
    readonly band: BandScale;
    /** the value axis (vertical): maps a value to a pixel y */
    readonly value: PixelMap;
    readonly series: readonly BarSeries[];
    /** grouped: side by side in the band; stacked: on top of each other */
    readonly mode: "grouped" | "stacked";
    /** the share of a group's width between grouped bars, 0–1 (default 0) */
    readonly groupPadding?: number;
}

/**
 * Bar rectangles for vertical bars. Grouped bars split the band; stacked bars pile positive values
 * up from zero and negative ones down from it, in series order.
 */
export function barRects(options: BarRectsOptions): BarRect[] {
    const { band, value, series, mode } = options;
    const zero = value.map(0);
    const rects: BarRect[] = [];
    const count = band.domain.length;
    if (mode === "grouped") {
        const padding = Math.min(1, Math.max(0, options.groupPadding ?? 0));
        const slot = band.bandwidth / Math.max(1, series.length);
        const width = slot * (1 - padding);
        for (let c = 0; c < count; c++) {
            const start = band.position(c);
            series.forEach((entry, s) => {
                const v = entry.values[c] as number;
                if (Number.isNaN(v)) {
                    return;
                }
                const top = value.map(v);
                rects.push({
                    seriesId: entry.seriesId,
                    index: c,
                    value: v,
                    x: start + s * slot + (slot - width) / 2,
                    y: Math.min(top, zero),
                    width,
                    height: Math.abs(zero - top),
                });
            });
        }
        return rects;
    }
    for (let c = 0; c < count; c++) {
        const start = band.position(c);
        let positive = 0;
        let negative = 0;
        for (const entry of series) {
            const v = entry.values[c] as number;
            if (Number.isNaN(v)) {
                continue;
            }
            const from = v >= 0 ? positive : negative;
            const to = from + v;
            if (v >= 0) positive = to;
            else negative = to;
            const a = value.map(from);
            const b = value.map(to);
            rects.push({
                seriesId: entry.seriesId,
                index: c,
                value: v,
                x: start,
                y: Math.min(a, b),
                width: band.bandwidth,
                height: Math.abs(a - b),
            });
        }
    }
    return rects;
}
