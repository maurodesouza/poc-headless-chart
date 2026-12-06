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
import type { ChartData, StoredSeries } from "../data/create-chart-data.ts";
import type { AxisScale } from "../engine/engine-types.ts";
import type { AnnouncedChange } from "../keyboard/announcement.ts";
import type { ChartLayout, LayoutInput } from "../marks/chart-layout.ts";
import {
    createLayoutView,
    type LayoutView,
} from "../marks/create-layout-view.ts";
import type { Guide, LayoutFrame, Mark } from "../marks/mark.ts";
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

    function view(input: LayoutInput): LayoutView {
        const { plot, state, data, axisBy } = input;
        const frame: LayoutFrame = Object.freeze({
            ...plot,
            cx: plot.x + plot.width / 2,
            cy: plot.y + plot.height / 2,
            radius: Math.min(plot.width, plot.height) / 2,
            innerRadius: 0,
        });
        const marks: Mark[] = [];
        const guides: Guide[] = [];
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
                    marks,
                    guides,
                );
                continue;
            }
            if (!CARTESIAN.has(series.kind) || !xAxis || !yAxis) continue;
            const xs = xAxis.scale;
            const ys = yAxis.scale;
            if (!isLinear(xs) || !isLinear(ys)) continue;
            const unit = Math.abs(xs.map(1) - xs.map(0));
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
                        marks.push({
                            seriesId: series.id,
                            index: i,
                            shape: {
                                type: "rect",
                                x: left,
                                y: Math.min(top, base),
                                width,
                                height: Math.abs(base - top),
                            },
                            x: left + width / 2,
                            y: top,
                            value: stored.y[i] as number,
                            fields: {
                                x0: stored.x[i] as number,
                                x1: x1
                                    ? (x1[i] as number)
                                    : (stored.x[i] as number) + 1,
                            },
                        });
                    }
                    break;
                }
                case "box":
                case "violin": {
                    const summary = quartilesOf(stored);
                    if (!summary) break;
                    const at = stored.x[0] as number;
                    const center = xs.map(at);
                    const width = unit * boxWidth;
                    const fields = {
                        q1: summary.q1,
                        median: summary.median,
                        q3: summary.q3,
                        low: summary.low,
                        high: summary.high,
                        count: summary.count,
                    };
                    let shape: Mark["shape"];
                    if (series.kind === "box") {
                        shape = {
                            type: "box",
                            x: center - width / 2,
                            width,
                            min: ys.map(summary.low),
                            q1: ys.map(summary.q1),
                            median: ys.map(summary.median),
                            q3: ys.map(summary.q3),
                            max: ys.map(summary.high),
                        };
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
                            const y = ys.map(curve.at[p] as number);
                            ring[p * 2] = center + half;
                            ring[p * 2 + 1] = y;
                            const back = (2 * n - 1 - p) * 2;
                            ring[back] = center - half;
                            ring[back + 1] = y;
                        }
                        shape = { type: "polygon", rings: [ring] };
                        guides.push({
                            kind: "median",
                            index: marks.length,
                            seriesId: series.id,
                            shape: {
                                type: "polyline",
                                points: Float64Array.of(
                                    center - width / 6,
                                    ys.map(summary.median),
                                    center + width / 6,
                                    ys.map(summary.median),
                                ),
                                width: 2,
                            },
                            x: center,
                            y: ys.map(summary.median),
                            value: summary.median,
                        });
                    }
                    const ref = {
                        seriesId: series.id,
                        index: summary.medianIndex,
                    };
                    nextBoxes.push({ ref, at });
                    marks.push({
                        seriesId: series.id,
                        index: summary.medianIndex,
                        part: series.kind,
                        shape,
                        x: center,
                        y: ys.map(summary.median),
                        value: summary.median,
                        fields,
                    });
                    const outliers: PointRef[] = [];
                    for (const index of summary.outliers) {
                        const y = ys.map(stored.y[index] as number);
                        outliers.push({ seriesId: series.id, index });
                        marks.push({
                            seriesId: series.id,
                            index,
                            part: "outlier",
                            shape: { type: "circle", cx: center, cy: y, r: 3 },
                            x: center,
                            y,
                            value: stored.y[index] as number,
                        });
                    }
                    outliersOf.set(series.id, outliers);
                    break;
                }
                case "candlestick":
                case "ohlc": {
                    const low = Math.min(xAxis.domain[0], xAxis.domain[1]);
                    const high = Math.max(xAxis.domain[0], xAxis.domain[1]);
                    const buckets = Math.max(
                        1,
                        Math.floor(plot.width / minColumn),
                    );
                    const bars = downsampleOhlc(stored, {
                        from: low,
                        to: high,
                        buckets,
                    });
                    const aggregated =
                        bars.length > 0 &&
                        bars.count.some((count) => count > 1);
                    // a bar's column: the plot over the buckets when aggregated, else the bars' spacing
                    const spacing =
                        stored.length > 1
                            ? Math.abs(
                                  xs.map(stored.x[1] as number) -
                                      xs.map(stored.x[0] as number),
                              )
                            : plot.width;
                    const column = aggregated
                        ? plot.width / buckets
                        : Math.max(1, spacing);
                    const width = Math.max(1, column * candleWidth);
                    // the volume pane: the plot's bottom share, scaled to the highest volume drawn
                    const hasVolume =
                        volumeShare > 0 && stored.fields?.volume !== undefined;
                    let topVolume = 0;
                    if (hasVolume) {
                        for (let b = 0; b < bars.length; b++) {
                            topVolume = Math.max(
                                topVolume,
                                bars.volume[b] as number,
                            );
                        }
                    }
                    const vBase = plot.y + plot.height;
                    const vHeight = plot.height * volumeShare;
                    for (let b = 0; b < bars.length; b++) {
                        if ((bars.count[b] as number) === 0) continue;
                        const row = bars.index[b] as number;
                        // aggregated: the middle of the bar's column; else the bar's own x
                        const center = aggregated
                            ? xs.map(low + ((high - low) * (b + 0.5)) / buckets)
                            : xs.map(bars.x[b] as number);
                        const fields = {
                            open: bars.open[b] as number,
                            high: bars.high[b] as number,
                            low: bars.low[b] as number,
                            close: bars.close[b] as number,
                            volume: bars.volume[b] as number,
                            bars: bars.count[b] as number,
                        };
                        const closeY = ys.map(fields.close);
                        marks.push({
                            seriesId: series.id,
                            index: row,
                            shape: {
                                type: "candle",
                                x: center - width / 2,
                                width,
                                open: ys.map(fields.open),
                                high: ys.map(fields.high),
                                low: ys.map(fields.low),
                                close: closeY,
                                style:
                                    series.kind === "ohlc" ? "ohlc" : "candle",
                            },
                            x: center,
                            y: closeY,
                            value: fields.close,
                            fields,
                        });
                        if (hasVolume && topVolume > 0) {
                            const top =
                                vBase - (fields.volume / topVolume) * vHeight;
                            marks.push({
                                seriesId: series.id,
                                index: row,
                                part: "volume",
                                shape: {
                                    type: "rect",
                                    x: center - width / 2,
                                    y: Math.min(top, vBase),
                                    width,
                                    height: Math.abs(vBase - top),
                                },
                                x: center,
                                y: top,
                                value: fields.volume,
                                fields,
                            });
                        }
                    }
                    break;
                }
                case "heatmap": {
                    const values = stored.fields?.value ?? stored.y;
                    for (let i = 0; i < stored.length; i++) {
                        // a cell spans its value's unit, ± 0.5, on any scale (a log axis too)
                        const vx = stored.x[i] as number;
                        const vy = stored.y[i] as number;
                        const xa = xs.map(vx - 0.5);
                        const xb = xs.map(vx + 0.5);
                        const ya = ys.map(vy - 0.5);
                        const yb = ys.map(vy + 0.5);
                        if (!Number.isFinite(xa + xb + ya + yb)) continue;
                        const left = Math.min(xa, xb);
                        const width = Math.abs(xb - xa);
                        const top = Math.min(ya, yb);
                        const height = Math.abs(yb - ya);
                        const cx = left + width / 2;
                        const cy = top + height / 2;
                        if (left + width < plot.x || left > plot.x + plot.width)
                            continue;
                        if (top + height < plot.y || top > plot.y + plot.height)
                            continue;
                        const value = values[i] as number;
                        marks.push({
                            seriesId: series.id,
                            index: i,
                            shape: {
                                type: "rect",
                                x: left,
                                y: top,
                                width,
                                height,
                            },
                            x: cx,
                            y: cy,
                            value,
                            ...(heat ? { tone: heat.tone(value) } : {}),
                            fields: { value },
                        });
                    }
                    break;
                }
            }
        }
        boxes = nextBoxes.sort((a, b) => a.at - b.at).map((entry) => entry.ref);
        return createLayoutView({
            marks,
            guides,
            frame,
            slop: 2,
            hittable: (mark) => mark.part !== "volume",
        });
    }

    function placeCalendar(
        series: SeriesDescriptor,
        stored: StoredSeries,
        plot: LayoutInput["plot"],
        tone: SequentialScale | undefined,
        marks: Mark[],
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
            marks.push({
                seriesId: series.id,
                index,
                shape: {
                    type: "rect",
                    x: x + 1,
                    y: y + 1,
                    width: size - 2,
                    height: size - 2,
                },
                x: x + size / 2,
                y: y + size / 2,
                value,
                ...(tone && Number.isFinite(value)
                    ? { tone: tone.tone(value) }
                    : {}),
            });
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
        view,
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
