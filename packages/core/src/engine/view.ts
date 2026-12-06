// The view: everything a renderer draws, computed from the model's state, the data and the size.
// Memoised at two levels: the whole view (the same object while nothing changed), and each axis
// and series (an axis is rebuilt when its domain or range changes; a series' geometry only when
// its data revision, its descriptor or one of its axes changed). A zoom on one axis recomputes
// only the series drawn on it.
import {
    identityTransform,
    sameTransform,
    scaleTransform,
    type ViewTransform,
} from "../coord/view-transform.ts";
import type { ChartData, StoredSeries } from "../data/create-chart-data.ts";
import { downsampleMinMax } from "../downsample/downsample-min-max.ts";
import {
    createMinMaxIndex,
    type MinMaxIndex,
} from "../downsample/min-max-index.ts";
import { areaPath } from "../geometry/area-path.ts";
import { type BarRect, barRects } from "../geometry/bar-rects.ts";
import { type Direction, inlineRange } from "../geometry/inline-range.ts";
import { linePath } from "../geometry/line-path.ts";
import { projectPoints } from "../geometry/project-points.ts";
import type { ChartLayout, LayoutInput } from "../marks/chart-layout.ts";
import {
    type BufferView,
    createBufferView,
} from "../marks/create-buffer-view.ts";
import type { LayoutView } from "../marks/create-layout-view.ts";
import { emptyMarkBuffers, type MarkBuffers } from "../marks/mark-buffers.ts";
import { barBuffers, seriesBuffers } from "../marks/series-buffers.ts";
import type {
    AxisDescriptor,
    ChartState,
    SeriesDescriptor,
} from "../model/chart-types.ts";
import type { ChartModel } from "../model/create-chart-model.ts";
import { createBandScale } from "../scale/create-band-scale.ts";
import { createLinearScale } from "../scale/create-linear-scale.ts";
import { createLogScale } from "../scale/create-log-scale.ts";
import { createTimeScale } from "../scale/create-time-scale.ts";
import type { Range } from "../scale/range.ts";
import { linearTicks } from "../tick/linear-ticks.ts";
import { timeTicks } from "../tick/time-ticks.ts";
import type {
    AxisView,
    ChartView,
    Insets,
    PlotRect,
    SeriesView,
    Tick,
    ViewStats,
} from "./engine-types.ts";

export interface ViewLayout {
    readonly width: number;
    readonly height: number;
    readonly insets: Insets;
    readonly direction: Direction;
}

/** Pixels per tick, by dimension: about one tick per 90 px across, per 50 px down. */
const TICK_SPACING = { x: 90, y: 50 } as const;

const EMPTY_BARS: readonly BarRect[] = Object.freeze([]);
/** The kinds the cartesian view draws itself; a layout draws the others (decision 41). */
const SERIES_VIEW_KINDS = new Set(["line", "area", "scatter", "bar"]);
const FALLBACK_DOMAIN: Range = [0, 1];

interface AxisEntry {
    readonly key: readonly unknown[];
    readonly view: AxisView;
}

interface SeriesEntry {
    readonly key: readonly unknown[];
    readonly view: SeriesView;
}

const sameKey = (a: readonly unknown[], b: readonly unknown[]) =>
    a.length === b.length &&
    a.every((value, index) => Object.is(value, b[index]));

/** The domain bars need on a value axis: zero, and every bar's end (stacked: the sums). */
function barDomain(
    axisId: string,
    state: ChartState,
    data: ChartData,
): Range | undefined {
    const bars = state.series.filter(
        (entry) => entry.kind === "bar" && entry.yAxisId === axisId,
    );
    if (bars.length === 0) return undefined;
    let low = 0;
    let high = 0;
    const stackedAxes = new Set(
        state.axes
            .filter((axis) => axis.barMode === "stacked")
            .map((axis) => axis.id),
    );
    const sums = new Map<string, { positive: number[]; negative: number[] }>();
    for (const entry of bars) {
        const stored = data.get(entry.id);
        if (!stored) continue;
        const stacked = stackedAxes.has(entry.xAxisId);
        const totals = sums.get(entry.xAxisId) ?? {
            positive: [],
            negative: [],
        };
        sums.set(entry.xAxisId, totals);
        for (let i = 0; i < stored.length; i++) {
            const value = stored.y[i] as number;
            if (Number.isNaN(value)) continue;
            if (!stacked) {
                low = Math.min(low, value);
                high = Math.max(high, value);
                continue;
            }
            const side = value >= 0 ? totals.positive : totals.negative;
            side[i] = (side[i] ?? 0) + value;
            low = Math.min(low, side[i] as number);
            high = Math.max(high, side[i] as number);
        }
    }
    return low < high ? [low, high] : undefined;
}

/** Series at least this long get a min-max block index (built once, on first use). */
const INDEXED_LENGTH = 100_000;
/** By stored series (a new object on every `data.set`); null: the series has gaps. */
const minMaxIndexes = new WeakMap<StoredSeries, MinMaxIndex | null>();

function minMaxIndexOf(stored: StoredSeries): MinMaxIndex | undefined {
    if (stored.length < INDEXED_LENGTH) return undefined;
    let index = minMaxIndexes.get(stored);
    if (index === undefined) {
        index = createMinMaxIndex(stored) ?? null;
        minMaxIndexes.set(stored, index);
    }
    return index ?? undefined;
}

function buildAxis(
    axis: AxisDescriptor,
    domain: Range,
    zoomed: boolean,
    range: Range,
    length: number,
): AxisView {
    const count = Math.max(
        2,
        Math.round(length / TICK_SPACING[axis.dimension]),
    );
    if (axis.scale === "band") {
        const categories = axis.categories ?? [];
        const scale = createBandScale({
            domain: categories,
            range,
            paddingInner: 0.2,
            paddingOuter: 0.1,
        });
        const ticks: Tick[] = categories.map((_, index) => ({
            value: index,
            position: scale.position(index) + scale.bandwidth / 2,
        }));
        return Object.freeze({
            axisId: axis.id,
            dimension: axis.dimension,
            scale,
            domain: [0, categories.length] as Range,
            zoomed: false,
            ticks: Object.freeze(ticks),
        });
    }
    if (axis.scale === "log") {
        // a log axis: its domain kept positive (a zero or negative end is moved to a decade
        // below the other), ticks at powers of ten
        const [d0, d1] = domain;
        const safe: Range =
            d0 > 0 && d1 > 0
                ? domain
                : [d0 > 0 ? d0 : Math.max(d1, 1) / 1000, d1 > 0 ? d1 : 1];
        let scale = createLogScale({ domain: safe, range });
        if (axis.nice && !zoomed) scale = scale.nice();
        const ticks: Tick[] = scale
            .ticks(count)
            .map((value) => ({ value, position: scale.map(value) }));
        return Object.freeze({
            axisId: axis.id,
            dimension: axis.dimension,
            scale,
            domain: scale.domain,
            zoomed,
            ticks: Object.freeze(ticks),
        });
    }
    if (axis.scale === "time") {
        let scale = createTimeScale({
            domain,
            range,
            timeZone: axis.timeZone ?? "UTC",
        });
        if (axis.nice && !zoomed) scale = scale.nice(count);
        const { values, interval } = timeTicks(
            scale.domain[0],
            scale.domain[1],
            count,
            scale.timeZone,
        );
        return Object.freeze({
            axisId: axis.id,
            dimension: axis.dimension,
            scale,
            domain: scale.domain,
            zoomed,
            interval,
            ticks: Object.freeze(
                values.map((value) => ({ value, position: scale.map(value) })),
            ),
        });
    }
    let scale = createLinearScale({ domain, range });
    if (axis.nice && !zoomed) scale = scale.nice(count);
    const values = linearTicks(scale.domain[0], scale.domain[1], count);
    return Object.freeze({
        axisId: axis.id,
        dimension: axis.dimension,
        scale,
        domain: scale.domain,
        zoomed,
        ticks: Object.freeze(
            values.map((value) => ({ value, position: scale.map(value) })),
        ),
    });
}

/** The geometry of one line, area or scatter series. */
function buildSeries(
    descriptor: SeriesDescriptor,
    stored: StoredSeries | undefined,
    xAxis: AxisView,
    yAxis: AxisView,
    plot: PlotRect,
    bars: readonly BarRect[],
    /** runs a lazy part (projection, downsampling) when it is first read, counting its time */
    timed: <T>(work: () => T) => T,
    /** the series' buffers, counted as a layout run when new */
    buffersOf: (made: () => MarkBuffers) => MarkBuffers,
): SeriesView {
    const base = {
        seriesId: descriptor.id,
        kind: descriptor.kind,
        xAxisId: descriptor.xAxisId,
        yAxisId: descriptor.yAxisId,
    };
    // no geometry of its own: a bar series' rectangles (made on first read), or nothing
    const flat = () => {
        let buffers: MarkBuffers | undefined;
        const view = {
            ...base,
            points: new Float32Array(),
            length: 0,
            start: 0,
            downsampled: false,
            path: "",
            line: "",
            bars,
            transform: identityTransform(),
        };
        Object.defineProperty(view, "buffers", {
            enumerable: true,
            get: () => {
                buffers ??=
                    bars.length > 0
                        ? buffersOf(() => timed(() => barBuffers(bars)))
                        : emptyMarkBuffers();
                return buffers;
            },
        });
        return Object.freeze(view) as SeriesView;
    };
    if (!stored || descriptor.kind === "bar" || xAxis.scale.kind === "band") {
        return flat();
    }
    const xScale = xAxis.scale;
    const yScale = yAxis.scale.kind === "band" ? undefined : yAxis.scale;
    if (!yScale) return flat();
    const buffers = buffersOf(() =>
        seriesBuffers(descriptor.id, descriptor.kind, stored),
    );
    const transform: ViewTransform = scaleTransform(xScale, yScale);
    if (descriptor.kind === "scatter") {
        // projected on first read: a renderer that previews a zoom by transforming its last frame,
        // and the hover (which queries the data through the scales), never pay for it
        let points: Float32Array | undefined;
        const view = {
            ...base,
            length: stored.length,
            start: 0,
            downsampled: false,
            path: "",
            line: "",
            bars,
            buffers,
            transform,
        };
        Object.defineProperty(view, "points", {
            enumerable: true,
            get: () => {
                // the series' buffers through its transform (Epic G)
                points ??= timed(() =>
                    projectPoints(
                        stored.x,
                        stored.y,
                        stored.length,
                        transform.x,
                        transform.y,
                    ),
                );
                return points;
            },
        });
        return Object.freeze(view) as SeriesView;
    }
    // downsampled and projected on first read: a renderer that draws the data itself (WebGL,
    // zoomed by uniforms) never pays for it, and neither does a frame nobody draws lines in
    let geometry:
        | {
              points: Float32Array;
              length: number;
              start: number;
              downsampled: boolean;
              path: string;
              line: string;
          }
        | undefined;
    const build = () => {
        const [from, to] = xAxis.domain;
        const sampled = downsampleMinMax(
            stored,
            {
                from: Math.min(from, to),
                to: Math.max(from, to),
                buckets: Math.max(1, Math.round(plot.width)),
            },
            minMaxIndexOf(stored),
        );
        const points = projectPoints(
            sampled.x,
            sampled.y,
            sampled.length,
            transform.x,
            transform.y,
        );
        const [d0, d1] = yAxis.domain;
        const zero = yScale.map(
            Math.min(Math.max(0, Math.min(d0, d1)), Math.max(d0, d1)),
        );
        const line = linePath(points, sampled.length);
        return {
            points,
            length: sampled.length,
            start: sampled.start,
            downsampled: sampled.length < sampled.end - sampled.start,
            path:
                descriptor.kind === "area"
                    ? areaPath(points, sampled.length, zero)
                    : line,
            line,
        };
    };
    const compute = () => {
        geometry ??= timed(build);
        return geometry;
    };
    const view = { ...base, bars, buffers, transform };
    for (const key of [
        "points",
        "length",
        "start",
        "downsampled",
        "path",
        "line",
    ] as const) {
        Object.defineProperty(view, key, {
            enumerable: true,
            get: () => compute()[key],
        });
    }
    return Object.freeze(view) as SeriesView;
}

/** A memoised view computer over a model and a data store. */
export function createViewComputer(
    model: ChartModel,
    data: ChartData,
    now: () => number,
    extentOf: (axisId: string, state: ChartState) => Range | undefined,
    /** the family's layout, when the chart has one: its marks join the view */
    chartLayout?: ChartLayout,
) {
    let last:
        | {
              state: ChartState;
              revision: number;
              layout: ViewLayout;
              layoutRevision: number;
              view: ChartView;
          }
        | undefined;
    let layoutCache: { key: readonly unknown[]; view: LayoutView } | undefined;
    let axisCache = new Map<string, AxisEntry>();
    let seriesCache = new Map<string, SeriesEntry>();
    let barCache:
        | { key: readonly unknown[]; bars: Map<string, BarRect[]> }
        | undefined;
    let stats: ViewStats = {
        computeMs: 0,
        recomputedSeries: 0,
        computations: 0,
        layoutRuns: 0,
    };
    let layoutRuns = 0;
    const seenBuffers = new WeakSet<MarkBuffers>();
    const buffersOf = (made: () => MarkBuffers) => {
        const buffers = made();
        if (!seenBuffers.has(buffers)) {
            seenBuffers.add(buffers);
            layoutRuns += 1;
        }
        return buffers;
    };
    /** a buffer layout's view, kept while its layout key holds (a viewport step reuses it) */
    let bufferCache: { key: readonly unknown[]; view: BufferView } | undefined;
    /** the lazy parts' time, added to the view that made them (read with the stats) */
    let lazyMs = 0;
    const timed = <T>(work: () => T): T => {
        const started = now();
        try {
            return work();
        } finally {
            lazyMs += now() - started;
        }
    };

    function compute(layout: ViewLayout): ChartView {
        const state = model.get("chart-state");
        const revision = data.revision();
        const layoutRevision = chartLayout?.revision?.() ?? 0;
        if (
            last &&
            last.state === state &&
            last.revision === revision &&
            last.layoutRevision === layoutRevision &&
            last.layout.width === layout.width &&
            last.layout.height === layout.height &&
            last.layout.direction === layout.direction &&
            last.layout.insets === layout.insets
        ) {
            return last.view;
        }
        const started = now();
        const chart = state;
        const { insets, direction } = layout;
        const plot: PlotRect = Object.freeze({
            x: direction === "rtl" ? insets.end : insets.start,
            y: insets.top,
            width: Math.max(0, layout.width - insets.start - insets.end),
            height: Math.max(0, layout.height - insets.top - insets.bottom),
        });
        const xRange = inlineRange(plot.x, plot.x + plot.width, direction);
        const yRange: Range = [plot.y + plot.height, plot.y];

        const nextAxes = new Map<string, AxisEntry>();
        const axisBy: Record<string, AxisView> = {};
        for (const axis of chart.axes) {
            const zoomedDomain = chart.viewport[axis.id];
            const fullDomain =
                axis.dimension === "y" && !axis.extent
                    ? (barDomain(axis.id, chart, data) ??
                      extentOf(axis.id, chart))
                    : extentOf(axis.id, chart);
            const domain = zoomedDomain ?? fullDomain ?? FALLBACK_DOMAIN;
            const range = axis.dimension === "x" ? xRange : yRange;
            const key = [
                axis,
                domain[0],
                domain[1],
                range[0],
                range[1],
                zoomedDomain !== undefined,
            ];
            const previous = axisCache.get(axis.id);
            const entry =
                previous && sameKey(previous.key, key)
                    ? previous
                    : {
                          key,
                          view: buildAxis(
                              axis,
                              domain,
                              zoomedDomain !== undefined,
                              range,
                              axis.dimension === "x" ? plot.width : plot.height,
                          ),
                      };
            nextAxes.set(axis.id, entry);
            axisBy[axis.id] = entry.view;
        }
        axisCache = nextAxes;

        const visible = model.get("visible-series");
        const barSeries = visible.filter((entry) => entry.kind === "bar");
        const barKey = [
            ...barSeries.flatMap((entry) => [
                entry,
                data.revision(entry.id),
                axisBy[entry.xAxisId],
                axisBy[entry.yAxisId],
            ]),
        ];
        if (!barCache || !sameKey(barCache.key, barKey)) {
            const bars = new Map<string, BarRect[]>();
            const byAxis = new Map<string, SeriesDescriptor[]>();
            for (const entry of barSeries) {
                const group = `${entry.xAxisId}\u0000${entry.yAxisId}`;
                byAxis.set(group, [...(byAxis.get(group) ?? []), entry]);
            }
            for (const group of byAxis.values()) {
                const first = group[0] as SeriesDescriptor;
                const band = axisBy[first.xAxisId]?.scale;
                const value = axisBy[first.yAxisId]?.scale;
                if (band?.kind !== "band" || !value || value.kind === "band")
                    continue;
                const axis = chart.axes.find(
                    (entry) => entry.id === first.xAxisId,
                );
                for (const rect of barRects({
                    band,
                    value,
                    mode: axis?.barMode ?? "grouped",
                    series: group.map((entry) => ({
                        seriesId: entry.id,
                        values: data.get(entry.id)?.y ?? [],
                    })),
                })) {
                    bars.set(rect.seriesId, [
                        ...(bars.get(rect.seriesId) ?? []),
                        rect,
                    ]);
                }
            }
            barCache = { key: barKey, bars };
        }

        let recomputed = 0;
        const nextSeries = new Map<string, SeriesEntry>();
        const series: SeriesView[] = [];
        for (const descriptor of visible) {
            if (!SERIES_VIEW_KINDS.has(descriptor.kind)) continue;
            const xAxis = axisBy[descriptor.xAxisId];
            const yAxis = axisBy[descriptor.yAxisId];
            if (!xAxis || !yAxis) continue;
            const bars = barCache.bars.get(descriptor.id) ?? EMPTY_BARS;
            const key = [
                descriptor,
                data.revision(descriptor.id),
                xAxis,
                yAxis,
                bars,
            ];
            const previous = seriesCache.get(descriptor.id);
            let entry = previous;
            if (!previous || !sameKey(previous.key, key)) {
                recomputed++;
                entry = {
                    key,
                    view: buildSeries(
                        descriptor,
                        data.get(descriptor.id),
                        xAxis,
                        yAxis,
                        plot,
                        Object.freeze(bars),
                        timed,
                        buffersOf,
                    ),
                };
            }
            nextSeries.set(descriptor.id, entry as SeriesEntry);
            series.push((entry as SeriesEntry).view);
        }
        seriesCache = nextSeries;

        const previousView = last?.view;
        const sameSeries =
            previousView !== undefined &&
            previousView.series.length === series.length &&
            previousView.series.every(
                (entry, index) => entry === series[index],
            );
        const sameAxes =
            previousView !== undefined &&
            previousView.axes.length === chart.axes.length &&
            previousView.axes.every(
                (entry, index) => entry === axisBy[chart.axes[index]?.id ?? ""],
            );
        const finalPlot =
            previousView &&
            previousView.plot.x === plot.x &&
            previousView.plot.y === plot.y &&
            previousView.plot.width === plot.width &&
            previousView.plot.height === plot.height
                ? previousView.plot
                : plot;
        const finalAxisBy = sameAxes
            ? previousView.axisBy
            : Object.freeze(axisBy);
        let layoutView: LayoutView | undefined;
        if (chartLayout) {
            const input: LayoutInput = {
                state,
                data,
                plot: finalPlot,
                direction,
                axisBy: finalAxisBy,
            };
            if (chartLayout.buffers) {
                // the pipeline: a new layout only when what places the marks changed; a viewport
                // step is a new transform over the same buffers and index
                const key = [
                    state.series,
                    state.axes,
                    revision,
                    finalPlot.x,
                    finalPlot.y,
                    finalPlot.width,
                    finalPlot.height,
                    layoutRevision,
                    direction,
                    ...(chartLayout.layoutKey?.(input) ?? []),
                ];
                const transform =
                    chartLayout.transform?.(input) ?? identityTransform();
                if (!bufferCache || !sameKey(bufferCache.key, key)) {
                    layoutRuns += 1;
                    bufferCache = {
                        key,
                        view: createBufferView({
                            ...chartLayout.buffers(input),
                            transform,
                        }),
                    };
                } else if (
                    !sameTransform(bufferCache.view.transform, transform)
                ) {
                    bufferCache = {
                        key,
                        view: bufferCache.view.withTransform(transform),
                    };
                }
                layoutView = bufferCache.view;
            } else if (chartLayout.view) {
                const key = [
                    state,
                    revision,
                    finalPlot,
                    finalAxisBy,
                    layoutRevision,
                    direction,
                ];
                if (!layoutCache || !sameKey(layoutCache.key, key)) {
                    layoutRuns += 1;
                    layoutCache = { key, view: chartLayout.view(input) };
                }
                layoutView = layoutCache.view;
            }
        }
        const view: ChartView = Object.freeze({
            width: layout.width,
            height: layout.height,
            plot: finalPlot,
            direction,
            axes: sameAxes
                ? previousView.axes
                : Object.freeze(
                      chart.axes.map((axis) => axisBy[axis.id] as AxisView),
                  ),
            axisBy: finalAxisBy,
            series: sameSeries ? previousView.series : Object.freeze(series),
            ...(layoutView ? { layout: layoutView } : {}),
        });
        last = { state, revision, layout, layoutRevision, view };
        lazyMs = 0;
        stats = {
            computeMs: now() - started,
            recomputedSeries: recomputed,
            computations: stats.computations + 1,
            layoutRuns,
        };
        return view;
    }

    return {
        compute,
        /** the last view's cost, its lazy parts read so far included */
        stats: (): ViewStats => ({
            ...stats,
            computeMs: stats.computeMs + lazyMs,
            layoutRuns,
        }),
    };
}
