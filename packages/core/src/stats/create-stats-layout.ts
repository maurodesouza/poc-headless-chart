// The statistical, financial and matrix families (Q8): histogram, box plot, violin, candlestick
// and OHLC (with a volume pane), heatmap on the cartesian axes, and the calendar heatmap on its
// own week grid. One layout for all of them, since they share the cartesian axes, zoom and pan:
// it places their marks from the axes the engine computed, gives the axes their extents (a
// candle axis spans the lows to the highs, a histogram's x its bins' edges), and answers the
// keyboard where a row is not a point on a line (a box's outliers, a heatmap's grid, a calendar's
// weeks). The data shapes are parallel typed arrays in the data store (rule 5):
// - histogram: `x` a bin's start, `y` its count, field `x1` its end (`binValues`);
// - box, violin: one series per group, `x` the group's position (every row the same), `y` the raw values;
// - candlestick, ohlc: `x` the bar's position (an index skips the market's closed days), `y` the
//   close, fields `open`, `high`, `low`, `volume`;
// - heatmap: `x` the column, `y` the row, field `value`;
// - calendar: `x` a day (ms, UTC), `y` its value.

import { cartesianTransform } from "../coord/cartesian-transform.ts";
import { identityTransform } from "../coord/view-transform.ts";
import type { ChartData, StoredSeries } from "../data/create-chart-data.ts";
import type { AxisScale, AxisView } from "../engine/engine-types.ts";
import type { AnnouncedChange } from "../keyboard/announcement.ts";
import type {
    BufferLayout,
    ChartLayout,
    LayoutInput,
} from "../marks/chart-layout.ts";
import {
    createMarkBuffersBuilder,
    type MarkBuffersBuilder,
} from "../marks/create-mark-buffers-builder.ts";
import type { Guide, LayoutFrame } from "../marks/mark.ts";
import type {
    ChartState,
    PointRef,
    SeriesDescriptor,
} from "../model/chart-types.ts";
import {
    createSequentialScale,
    type SequentialScale,
} from "../scale/create-sequential-scale.ts";
import type { Range } from "../scale/range.ts";
import { downsampleOhlc } from "../transform/downsample-ohlc.ts";
import { densityOf, fieldExtent, quartilesOf } from "./stats-summary.ts";

export interface StatsLayoutOptions {
    /**
     * the share of the plot's height the candles' volume bars take at the bottom, scaled to the
     * highest volume drawn (default 0.2; 0: no volume bars); the price axis leaves that room
     */
    readonly volumeShare?: number;
    /** a box's or a violin's width, in x units (default 0.6) */
    readonly boxWidth?: number;
    /** a candle's body width, in its column (default 0.7) */
    readonly candleWidth?: number;
    /** the narrowest column a bar may have before bars are aggregated, pixels (default 3) */
    readonly minColumn?: number;
    /** tones of the heatmap and calendar colour scale (default 9) */
    readonly steps?: number;
    /** how values spread over the tones (default linear) */
    readonly curve?: "linear" | "sqrt" | "log";
}

const CARTESIAN = new Set([
    "histogram",
    "box",
    "violin",
    "candlestick",
    "ohlc",
    "heatmap",
]);
const DAY = 86_400_000;

const isLinear = (
    scale: AxisScale | undefined,
): scale is Exclude<AxisScale, { kind: "band" }> =>
    scale !== undefined && scale.kind !== "band";

function union(a: Range | undefined, b: Range | undefined): Range | undefined {
    if (!a) return b;
    if (!b) return a;
    return [Math.min(a[0], b[0]), Math.max(a[1], b[1])];
}

/** The rows of a calendar series, by UTC day, and its week grid. */
interface CalendarGrid {
    readonly firstDay: number;
    readonly byDay: Map<number, number>;
    readonly weeks: number;
}
const calendars = new WeakMap<StoredSeries, CalendarGrid>();
function calendarOf(stored: StoredSeries): CalendarGrid {
    const cached = calendars.get(stored);
    if (cached) return cached;
    const byDay = new Map<number, number>();
    let first = Number.POSITIVE_INFINITY;
    let last = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < stored.x.length; i++) {
        const day = Math.floor((stored.x[i] as number) / DAY);
        byDay.set(day, i);
        first = Math.min(first, day);
        last = Math.max(last, day);
    }
    // weeks start on Monday (1970-01-01, day 0, was a Thursday)
    const weekday = (day: number) => (((day + 3) % 7) + 7) % 7;
    const firstDay = Number.isFinite(first) ? first - weekday(first) : 0;
    const weeks = Number.isFinite(last)
        ? Math.floor((last - firstDay) / 7) + 1
        : 0;
    const grid = { firstDay, byDay, weeks };
    calendars.set(stored, grid);
    return grid;
}

/** A heatmap's cells by `column,row`. */
const grids = new WeakMap<StoredSeries, Map<string, number>>();
function heatmapGrid(stored: StoredSeries): Map<string, number> {
    let grid = grids.get(stored);
    if (!grid) {
        grid = new Map();
        for (let i = 0; i < stored.x.length; i++)
            grid.set(`${stored.x[i]},${stored.y[i]}`, i);
        grids.set(stored, grid);
    }
    return grid;
}

export function createStatsLayout(
    options: StatsLayoutOptions = {},
): ChartLayout {
    // 0 (or less) turns the volume pane off; a share is never more than 0.9 of the plot
    const share = options.volumeShare ?? 0.2;
    const volumeShare = share > 0 ? Math.min(0.9, share) : 0;
    const boxWidth = options.boxWidth ?? 0.6;
    const candleWidth = options.candleWidth ?? 0.7;
    const minColumn = Math.max(1, options.minColumn ?? 3);
    // the boxes and violins drawn last, in x order (the keyboard walks them)
    let boxes: PointRef[] = [];
    let outliersOf = new Map<string, PointRef[]>();

    const toneScale = (
        series: readonly SeriesDescriptor[],
        data: ChartData,
        kind: string,
    ): SequentialScale | undefined => {
        let domain: Range | undefined;
        for (const entry of series) {
            if (entry.kind !== kind) continue;
            const stored = data.get(entry.id);
            if (!stored) continue;
            domain = union(
                domain,
                fieldExtent(stored, kind === "heatmap" ? "value" : "y") as
                    | Range
                    | undefined,
            );
        }
        return domain
            ? createSequentialScale({
                  domain,
                  ...(options.steps !== undefined
                      ? { steps: options.steps }
                      : {}),
                  ...(options.curve !== undefined
                      ? { curve: options.curve }
                      : {}),
              })
            : undefined;
    };

    /**
     * Where the layout writes its marks (Epic H, #41). `data`: in the data space of one pair of
     * axes, the axes as the transform, so a zoom or a pan is a transform step (heatmaps, boxes,
     * candles); a candle series lays out again only when its level or its slot changes
     * (`candleLevel`). `pixels`: in pixels, laid out again when an axis changes, as before the
     * pipeline: a chart with a histogram (its bars keep a pixel's gap), a violin (its median is a
     * guide, and guides are pixels), a calendar beside cartesian series, or series on several
     * pairs of axes. Those are small: a few bins, boxes or curves.
     */
    function spaceOf(
        input: LayoutInput,
    ):
        | { readonly kind: "pixels" }
        | { readonly kind: "data"; readonly x: string; readonly y: string }
        | { readonly kind: "none" } {
        let pair: { x: string; y: string } | undefined;
        let calendar = false;
        for (const series of input.state.series) {
            if (series.hidden) continue;
            if (series.kind === "calendar") {
                calendar = true;
                continue;
            }
            if (!CARTESIAN.has(series.kind)) continue;
            if (series.kind === "histogram" || series.kind === "violin")
                return { kind: "pixels" };
            const xs = input.axisBy[series.xAxisId]?.scale;
            const ys = input.axisBy[series.yAxisId]?.scale;
            if (!isLinear(xs) || !isLinear(ys)) continue;
            if (!pair) pair = { x: series.xAxisId, y: series.yAxisId };
            else if (pair.x !== series.xAxisId || pair.y !== series.yAxisId)
                return { kind: "pixels" };
        }
        if (pair && calendar) return { kind: "pixels" };
        return pair ? { kind: "data", ...pair } : { kind: "none" };
    }

    /**
     * A candle series' level of detail: columns of `2^level` bars on a grid of the series' own x
     * (so a column holds the same bars from one step to the next), the finest whose columns are
     * at least `minColumn` pixels wide; and the slot of columns laid out, three plot widths of
     * the level's widest view, aligned to it: a pan inside it and a zoom inside the level are
     * transform steps (the ECharts `large` candles re-lay out on every dataZoom step).
     */
    function candleLevel(
        stored: StoredSeries,
        xAxis: AxisView,
        plot: LayoutInput["plot"],
    ): { level: number; column: number; origin: number; slot: number } {
        const n = stored.length;
        const first = stored.x[0] as number;
        const last = stored.x[n - 1] as number;
        const spacing = n > 1 && last > first ? (last - first) / (n - 1) : 1;
        const [d0, d1] = xAxis.domain;
        const span = Math.abs(d1 - d0) || 1;
        const perUnit = plot.width / span;
        const wanted = minColumn / Math.max(spacing * perUnit, 1e-12);
        const level = wanted <= 1 ? 0 : Math.ceil(Math.log2(wanted));
        const column = spacing * 2 ** level;
        const origin = first - spacing / 2;
        // the widest view of this level: a plot of `minColumn`-wide columns
        const widest = Math.max(1, Math.ceil(plot.width / minColumn)) * column;
        const slot = Math.floor((Math.min(d0, d1) - origin) / widest);
        return { level, column, origin, slot };
    }

    function buffers(input: LayoutInput): BufferLayout {
        const { plot, state, data, axisBy } = input;
        const frame: LayoutFrame = Object.freeze({
            ...plot,
            cx: plot.x + plot.width / 2,
            cy: plot.y + plot.height / 2,
            radius: Math.min(plot.width, plot.height) / 2,
            innerRadius: 0,
        });
        const builder = createMarkBuffersBuilder();
        const guides: Guide[] = [];
        const space = spaceOf(input);
        const inPixels = space.kind === "pixels";
        const visible = state.series.filter((entry) => !entry.hidden);
        const heat = toneScale(visible, data, "heatmap");
        const calendarTone = toneScale(visible, data, "calendar");
        let peak = 0;
        for (const entry of visible) {
            if (entry.kind !== "violin") continue;
            const stored = data.get(entry.id);
            if (stored) peak = Math.max(peak, densityOf(stored).peak);
        }
        const nextBoxes: { ref: PointRef; at: number }[] = [];
        outliersOf = new Map();
        // volume bars after every candle: a point's first mark is its candle (markOf), and the
        // runs stay two, not one per mark
        const volumes: (() => void)[] = [];
        let marksBefore = 0;

        for (const series of visible) {
            const stored = data.get(series.id);
            if (!stored || stored.length === 0) continue;
            const xAxis = axisBy[series.xAxisId];
            const yAxis = axisBy[series.yAxisId];
            if (series.kind === "calendar") {
                placeCalendar(
                    series,
                    stored,
                    plot,
                    calendarTone,
                    builder,
                    guides,
                );
                continue;
            }
            if (!CARTESIAN.has(series.kind) || !xAxis || !yAxis) continue;
            const xs = xAxis.scale;
            const ys = yAxis.scale;
            if (!isLinear(xs) || !isLinear(ys)) continue;
            if (
                space.kind === "data" &&
                (series.xAxisId !== space.x || series.yAxisId !== space.y)
            )
                continue;
            // a value to the layout's space: pixels, or the data as it is
            const X = inPixels ? (v: number) => xs.map(v) : (v: number) => v;
            const Y = inPixels ? (v: number) => ys.map(v) : (v: number) => v;
            const unit = inPixels ? Math.abs(xs.map(1) - xs.map(0)) : 1;
            switch (series.kind) {
                case "histogram": {
                    const x1 = stored.fields?.x1;
                    const base = ys.map(Math.max(yAxis.domain[0], 0));
                    for (let i = 0; i < stored.length; i++) {
                        const a = xs.map(stored.x[i] as number);
                        const b = xs.map(
                            x1
                                ? (x1[i] as number)
                                : (stored.x[i] as number) + 1,
                        );
                        const top = ys.map(stored.y[i] as number);
                        const left = Math.min(a, b) + 0.5;
                        const width = Math.max(0, Math.abs(b - a) - 1);
                        if (
                            !Number.isFinite(top) ||
                            left > plot.x + plot.width ||
                            left + width < plot.x
                        )
                            continue;
                        builder
                            .mark(
                                series.id,
                                i,
                                left + width / 2,
                                top,
                                stored.y[i] as number,
                                {
                                    fields: {
                                        x0: stored.x[i] as number,
                                        x1: x1
                                            ? (x1[i] as number)
                                            : (stored.x[i] as number) + 1,
                                    },
                                },
                            )
                            .rect(
                                left,
                                Math.min(top, base),
                                width,
                                Math.abs(base - top),
                            );
                    }
                    break;
                }
                case "box":
                case "violin": {
                    const summary = quartilesOf(stored);
                    if (!summary) break;
                    const at = stored.x[0] as number;
                    const center = X(at);
                    const width = unit * boxWidth;
                    const fields = {
                        q1: summary.q1,
                        median: summary.median,
                        q3: summary.q3,
                        low: summary.low,
                        high: summary.high,
                        count: summary.count,
                    };
                    const ref = {
                        seriesId: series.id,
                        index: summary.medianIndex,
                    };
                    nextBoxes.push({ ref, at });
                    const shape = builder.mark(
                        series.id,
                        summary.medianIndex,
                        center,
                        Y(summary.median),
                        summary.median,
                        { part: series.kind, fields },
                    );
                    if (series.kind === "box") {
                        shape.box(
                            center - width / 2,
                            width,
                            Y(summary.low),
                            Y(summary.q1),
                            Y(summary.median),
                            Y(summary.q3),
                            Y(summary.high),
                        );
                    } else {
                        const curve = densityOf(stored);
                        const n = curve.at.length;
                        const ring = new Float64Array(n * 4);
                        for (let p = 0; p < n; p++) {
                            const half =
                                peak > 0
                                    ? ((curve.density[p] as number) / peak) *
                                      (width / 2)
                                    : 0;
                            const y = Y(curve.at[p] as number);
                            ring[p * 2] = center + half;
                            ring[p * 2 + 1] = y;
                            const back = (2 * n - 1 - p) * 2;
                            ring[back] = center - half;
                            ring[back + 1] = y;
                        }
                        shape.polygon([ring]);
                        guides.push({
                            kind: "median",
                            index: marksBefore,
                            seriesId: series.id,
                            shape: {
                                type: "polyline",
                                points: Float64Array.of(
                                    center - width / 6,
                                    Y(summary.median),
                                    center + width / 6,
                                    Y(summary.median),
                                ),
                                width: 2,
                            },
                            x: center,
                            y: Y(summary.median),
                            value: summary.median,
                        });
                    }
                    marksBefore += 1;
                    const outliers: PointRef[] = [];
                    for (const index of summary.outliers) {
                        const y = Y(stored.y[index] as number);
                        outliers.push({ seriesId: series.id, index });
                        builder
                            .mark(
                                series.id,
                                index,
                                center,
                                y,
                                stored.y[index] as number,
                                { part: "outlier" },
                            )
                            .circle(center, y, 3);
                        marksBefore += 1;
                    }
                    outliersOf.set(series.id, outliers);
                    break;
                }
                case "candlestick":
                case "ohlc":
                    marksBefore += placeCandles(
                        series,
                        stored,
                        xAxis,
                        plot,
                        inPixels ? xs : undefined,
                        inPixels ? ys : undefined,
                        builder,
                        volumes,
                    );
                    break;
                case "heatmap": {
                    const values = stored.fields?.value ?? stored.y;
                    for (let i = 0; i < stored.length; i++) {
                        // a cell spans its value's unit, ± 0.5, on any scale (a log axis too)
                        const vx = stored.x[i] as number;
                        const vy = stored.y[i] as number;
                        const value = values[i] as number;
                        const extras = {
                            ...(heat ? { tone: heat.tone(value) } : {}),
                            fields: { value },
                        };
                        if (!inPixels) {
                            // the transform maps the cell; the painters cull what is outside
                            if (!Number.isFinite(vx + vy)) continue;
                            builder
                                .mark(series.id, i, vx, vy, value, extras)
                                .rect(vx - 0.5, vy - 0.5, 1, 1);
                            marksBefore += 1;
                            continue;
                        }
                        const xa = xs.map(vx - 0.5);
                        const xb = xs.map(vx + 0.5);
                        const ya = ys.map(vy - 0.5);
                        const yb = ys.map(vy + 0.5);
                        if (!Number.isFinite(xa + xb + ya + yb)) continue;
                        const left = Math.min(xa, xb);
                        const width = Math.abs(xb - xa);
                        const top = Math.min(ya, yb);
                        const height = Math.abs(yb - ya);
                        if (left + width < plot.x || left > plot.x + plot.width)
                            continue;
                        if (top + height < plot.y || top > plot.y + plot.height)
                            continue;
                        builder
                            .mark(
                                series.id,
                                i,
                                left + width / 2,
                                top + height / 2,
                                value,
                                extras,
                            )
                            .rect(left, top, width, height);
                        marksBefore += 1;
                    }
                    break;
                }
            }
        }
        for (const volume of volumes) volume();
        boxes = nextBoxes.sort((a, b) => a.at - b.at).map((entry) => entry.ref);
        return {
            buffers: builder.finish(),
            guides,
            frame,
            slop: 2,
        };
    }

    /**
     * A candle series: its bars in the slot of its level (`candleLevel`), aggregated per column
     * past level 0 (the envelope kept: no high or low lost), and its volume pane after every
     * candle, in pixels along y (`yInPixels`: the price axis follows the zoom, the pane does
     * not). `xs`, `ys`: the scales when the layout is in pixels. Returns the candles written.
     */
    function placeCandles(
        series: SeriesDescriptor,
        stored: StoredSeries,
        xAxis: AxisView,
        plot: LayoutInput["plot"],
        xs: Exclude<AxisScale, { kind: "band" }> | undefined,
        ys: Exclude<AxisScale, { kind: "band" }> | undefined,
        builder: MarkBuffersBuilder,
        volumes: (() => void)[],
    ): number {
        const X = xs ? (v: number) => xs.map(v) : (v: number) => v;
        const Y = ys ? (v: number) => ys.map(v) : (v: number) => v;
        const { level, column, origin, slot } = candleLevel(
            stored,
            xAxis,
            plot,
        );
        let from: number;
        let to: number;
        if (xs) {
            // in pixels: the bars in view, as before the pipeline
            from = Math.min(xAxis.domain[0], xAxis.domain[1]);
            to = Math.max(xAxis.domain[0], xAxis.domain[1]);
        } else {
            const widest =
                Math.max(1, Math.ceil(plot.width / minColumn)) * column;
            from = origin + (slot - 1) * widest;
            to = origin + (slot + 2) * widest;
        }
        const columns = Math.max(1, Math.round((to - from) / column));
        const bars =
            level === 0
                ? downsampleOhlc(stored, { from, to, buckets: Infinity })
                : downsampleOhlc(stored, { from, to, buckets: columns });
        const aggregated = bars.length > 0 && bars.count.some((n) => n > 1);
        const width = column * candleWidth;
        const hasVolume =
            volumeShare > 0 && stored.fields?.volume !== undefined;
        let topVolume = 0;
        if (hasVolume) {
            for (let b = 0; b < bars.length; b++)
                topVolume = Math.max(topVolume, bars.volume[b] as number);
        }
        const vBase = plot.y + plot.height;
        const vHeight = plot.height * volumeShare;
        const style = series.kind === "ohlc" ? "ohlc" : "candle";
        const span = to - from;
        let written = 0;
        const centers = new Float64Array(bars.length);
        for (let b = 0; b < bars.length; b++) {
            if ((bars.count[b] as number) === 0) continue;
            // aggregated: the middle of the bar's column; else the bar's own x
            const at = aggregated
                ? from + (span * (b + 0.5)) / bars.length
                : (bars.x[b] as number);
            centers[b] = at;
            const fields = {
                open: bars.open[b] as number,
                high: bars.high[b] as number,
                low: bars.low[b] as number,
                close: bars.close[b] as number,
                volume: bars.volume[b] as number,
                bars: bars.count[b] as number,
            };
            const center = X(at);
            const half = xs
                ? Math.max(1, Math.abs(X(at + column) - X(at)) * candleWidth) /
                  2
                : width / 2;
            builder
                .mark(
                    series.id,
                    bars.index[b] as number,
                    center,
                    Y(fields.close),
                    fields.close,
                    { fields },
                )
                .candle(
                    center - half,
                    half * 2,
                    Y(fields.open),
                    Y(fields.high),
                    Y(fields.low),
                    Y(fields.close),
                    style,
                );
            written += 1;
        }
        if (hasVolume && topVolume > 0) {
            volumes.push(() => {
                for (let b = 0; b < bars.length; b++) {
                    if ((bars.count[b] as number) === 0) continue;
                    const at = centers[b] as number;
                    const volume = bars.volume[b] as number;
                    const top = vBase - (volume / topVolume) * vHeight;
                    const center = X(at);
                    const half = xs
                        ? Math.max(
                              1,
                              Math.abs(X(at + column) - X(at)) * candleWidth,
                          ) / 2
                        : width / 2;
                    builder
                        .mark(
                            series.id,
                            bars.index[b] as number,
                            center,
                            top,
                            volume,
                            {
                                part: "volume",
                                fields: {
                                    open: bars.open[b] as number,
                                    high: bars.high[b] as number,
                                    low: bars.low[b] as number,
                                    close: bars.close[b] as number,
                                    volume,
                                    bars: bars.count[b] as number,
                                },
                                yInPixels: true,
                            },
                        )
                        .rect(
                            center - half,
                            Math.min(top, vBase),
                            half * 2,
                            Math.abs(vBase - top),
                        );
                }
            });
        }
        return written;
    }

    function placeCalendar(
        series: SeriesDescriptor,
        stored: StoredSeries,
        plot: LayoutInput["plot"],
        tone: SequentialScale | undefined,
        builder: MarkBuffersBuilder,
        guides: Guide[],
    ) {
        const grid = calendarOf(stored);
        if (grid.weeks === 0) return;
        const size = Math.max(
            1,
            Math.min(plot.width / grid.weeks, plot.height / 7),
        );
        const left = plot.x + (plot.width - size * grid.weeks) / 2;
        const top = plot.y + (plot.height - size * 7) / 2;
        let month = -1;
        for (const [day, index] of grid.byDay) {
            const offset = day - grid.firstDay;
            const week = Math.floor(offset / 7);
            const weekday = offset % 7;
            const x = left + week * size;
            const y = top + weekday * size;
            const value = stored.y[index] as number;
            builder
                .mark(
                    series.id,
                    index,
                    x + size / 2,
                    y + size / 2,
                    value,
                    tone && Number.isFinite(value)
                        ? { tone: tone.tone(value) }
                        : undefined,
                )
                .rect(x + 1, y + 1, size - 2, size - 2);
            const date = new Date(day * DAY);
            if (date.getUTCDate() === 1 || month === -1) {
                const key = date.getUTCFullYear() * 12 + date.getUTCMonth();
                if (key !== month) {
                    month = key;
                    guides.push({
                        kind: "month",
                        index: guides.length,
                        seriesId: series.id,
                        shape: {
                            type: "polyline",
                            points: Float64Array.of(x, top, x, top + size * 7),
                            width: 1,
                        },
                        x,
                        y: top,
                        value: Date.UTC(
                            date.getUTCFullYear(),
                            date.getUTCMonth(),
                            1,
                        ),
                    });
                }
            }
        }
    }

    function extent(
        axisId: string,
        state: ChartState,
        data: ChartData,
    ): Range | undefined {
        let range: Range | undefined;
        const axis = state.axes.find((entry) => entry.id === axisId);
        if (!axis) return undefined;
        const isX = axis.dimension === "x";
        for (const series of state.series) {
            if (!CARTESIAN.has(series.kind)) continue;
            if ((isX ? series.xAxisId : series.yAxisId) !== axisId) continue;
            const stored = data.get(series.id);
            if (!stored) continue;
            switch (series.kind) {
                case "histogram":
                    range = isX
                        ? union(
                              range,
                              union(
                                  fieldExtent(stored, "x") as Range,
                                  fieldExtent(stored, "x1") as
                                      | Range
                                      | undefined,
                              ),
                          )
                        : union(range, [0, fieldExtent(stored, "y")?.[1] ?? 1]);
                    break;
                case "box":
                case "violin": {
                    if (isX) {
                        const at = stored.x[0] as number;
                        range = union(range, [at - 0.5, at + 0.5]);
                    } else {
                        const values = fieldExtent(stored, "y");
                        const pad =
                            series.kind === "violin"
                                ? densityOf(stored).bandwidth
                                : 0;
                        if (values)
                            range = union(range, [
                                values[0] - pad,
                                values[1] + pad,
                            ]);
                    }
                    break;
                }
                case "candlestick":
                case "ohlc": {
                    if (isX) {
                        const xs = fieldExtent(stored, "x");
                        if (xs)
                            range = union(range, [xs[0] - 0.5, xs[1] + 0.5]);
                    } else {
                        // the visible bars' lows to highs: the price axis follows a zoom
                        const zoomed = state.viewport[series.xAxisId];
                        let low: number | undefined;
                        let high: number | undefined;
                        if (zoomed) {
                            const envelope = downsampleOhlc(stored, {
                                from: Math.min(zoomed[0], zoomed[1]),
                                to: Math.max(zoomed[0], zoomed[1]),
                                buckets: 1,
                            });
                            if ((envelope.count[0] ?? 0) > 0) {
                                low = envelope.low[0];
                                high = envelope.high[0];
                            }
                        }
                        low ??= (fieldExtent(stored, "low") ??
                            fieldExtent(stored, "y"))?.[0];
                        high ??= (fieldExtent(stored, "high") ??
                            fieldExtent(stored, "y"))?.[1];
                        if (low !== undefined && high !== undefined) {
                            // room under the candles for the volume pane
                            const below =
                                stored.fields?.volume && volumeShare > 0
                                    ? ((high - low) * volumeShare) /
                                      (1 - volumeShare)
                                    : 0;
                            range = union(range, [low - below, high]);
                        }
                    }
                    break;
                }
                case "heatmap": {
                    const values = fieldExtent(stored, isX ? "x" : "y");
                    if (values)
                        range = union(range, [
                            values[0] - 0.5,
                            values[1] + 0.5,
                        ]);
                    break;
                }
            }
        }
        return range;
    }

    const layout: ChartLayout = {
        family: "statistical",
        buffers,
        layoutKey(input) {
            const space = spaceOf(input);
            // in pixels: every axis change places the marks again
            if (space.kind === "pixels") return [input.axisBy];
            if (space.kind === "none") return [];
            // in data: a candle series' level and slot (`candleLevel`)
            const key: unknown[] = [];
            for (const series of input.state.series) {
                if (series.hidden) continue;
                if (series.kind !== "candlestick" && series.kind !== "ohlc")
                    continue;
                const stored = input.data.get(series.id);
                const xAxis = input.axisBy[series.xAxisId];
                if (!stored || stored.length === 0 || !xAxis) continue;
                const { level, slot } = candleLevel(stored, xAxis, input.plot);
                key.push(level, slot);
            }
            return key;
        },
        transform(input) {
            const space = spaceOf(input);
            return space.kind === "data"
                ? cartesianTransform(input.axisBy, space.x, space.y)
                : identityTransform();
        },
        extent,
        key: (context) => {
            const { action, focused, input } = context;
            const series = focused
                ? input.state.series.find(
                      (entry) => entry.id === focused.seriesId,
                  )
                : undefined;
            const stored = focused
                ? input.data.get(focused.seriesId)
                : undefined;
            if (!focused || !series || !stored) {
                // nothing focused: a box chart starts on its first box (End: its last)
                if (boxes.length > 0) {
                    if (action === "last-point" || action === "previous-point")
                        return boxes[boxes.length - 1] ?? null;
                    if (
                        action === "next-point" ||
                        action === "first-point" ||
                        action === "next-series" ||
                        action === "previous-series"
                    )
                        return boxes[0] ?? null;
                }
                return undefined;
            }
            if (series.kind === "box" || series.kind === "violin") {
                const rank = boxes.findIndex(
                    (ref) => ref.seriesId === focused.seriesId,
                );
                const outliers = outliersOf.get(focused.seriesId) ?? [];
                const onOutlier = outliers.findIndex(
                    (ref) => ref.index === focused.index,
                );
                switch (action) {
                    case "next-point":
                    case "previous-point": {
                        if (onOutlier >= 0) {
                            const next =
                                outliers[
                                    onOutlier +
                                        (action === "next-point" ? 1 : -1)
                                ];
                            return next ?? null;
                        }
                        return (
                            boxes[rank + (action === "next-point" ? 1 : -1)] ??
                            null
                        );
                    }
                    case "first-point":
                        return boxes[0] ?? null;
                    case "last-point":
                        return boxes[boxes.length - 1] ?? null;
                    case "next-series":
                        // down into the box's outliers
                        return onOutlier >= 0 ? null : (outliers[0] ?? null);
                    case "previous-series":
                        return onOutlier >= 0 ? (boxes[rank] ?? null) : null;
                    default:
                        return undefined;
                }
            }
            if (series.kind === "heatmap") {
                const grid = heatmapGrid(stored);
                const x = stored.x[focused.index] as number;
                const y = stored.y[focused.index] as number;
                const move = (dx: number, dy: number) => {
                    const index = grid.get(`${x + dx},${y + dy}`);
                    return index === undefined
                        ? null
                        : { seriesId: focused.seriesId, index };
                };
                switch (action) {
                    case "next-point":
                        return move(1, 0);
                    case "previous-point":
                        return move(-1, 0);
                    case "next-series":
                        return move(0, -1);
                    case "previous-series":
                        return move(0, 1);
                    default:
                        return undefined;
                }
            }
            if (series.kind === "calendar") {
                const grid = calendarOf(stored);
                const day = Math.floor(
                    (stored.x[focused.index] as number) / DAY,
                );
                const step = {
                    "next-point": 7,
                    "previous-point": -7,
                    "next-series": 1,
                    "previous-series": -1,
                }[action as "next-point"];
                if (step === undefined) return undefined;
                const index = grid.byDay.get(day + step);
                return index === undefined
                    ? null
                    : { seriesId: focused.seriesId, index };
            }
            return undefined;
        },
        announce: (event, data): AnnouncedChange | undefined => {
            const { before, after } = event;
            const point = after.focusedPoint;
            if (event.transient || !point || point === before.focusedPoint)
                return undefined;
            const series = after.series.find(
                (entry) => entry.id === point.seriesId,
            );
            const stored = data.get(point.seriesId);
            if (!series || !stored || point.index >= stored.length)
                return undefined;
            const selected = after.selection.some(
                (entry) =>
                    entry.seriesId === point.seriesId &&
                    entry.index === point.index,
            );
            if (series.kind === "candlestick" || series.kind === "ohlc") {
                const f = stored.fields;
                return {
                    kind: "focus",
                    seriesId: point.seriesId,
                    index: point.index,
                    x: stored.x[point.index] as number,
                    y: stored.y[point.index] as number,
                    position: point.index + 1,
                    count: stored.length,
                    selected,
                    fields: {
                        open: (f?.open?.[point.index] ?? Number.NaN) as number,
                        high: (f?.high?.[point.index] ?? Number.NaN) as number,
                        low: (f?.low?.[point.index] ?? Number.NaN) as number,
                        close: stored.y[point.index] as number,
                        ...(f?.volume
                            ? { volume: f.volume[point.index] as number }
                            : {}),
                    },
                };
            }
            if (series.kind === "box" || series.kind === "violin") {
                const summary = quartilesOf(stored);
                if (!summary || point.index !== summary.medianIndex)
                    return undefined;
                const rank = boxes.findIndex(
                    (ref) => ref.seriesId === point.seriesId,
                );
                return {
                    kind: "focus",
                    seriesId: point.seriesId,
                    index: point.index,
                    x: stored.x[point.index] as number,
                    y: summary.median,
                    position: rank + 1,
                    count: boxes.length,
                    selected,
                    fields: {
                        q1: summary.q1,
                        median: summary.median,
                        q3: summary.q3,
                        low: summary.low,
                        high: summary.high,
                        count: summary.count,
                        outliers: summary.outliers.length,
                    },
                };
            }
            return undefined;
        },
    };
    return Object.freeze(layout);
}
