// The canvas renderer: a second renderer of the engine's view (AGENTS.md rule 1). It draws the
// view's marks (lines, areas, scatter points, bars) to a 2D context in the view's own CSS pixel
// coordinates, so they land where the SVG renderer would draw them. Everything interactive or
// textual (axes, crosshair, tooltip, hovered and selected points, focus) stays in the SVG/DOM
// layer over it. Framework-free: the painter subscribes to the engine itself and never waits for
// a framework render. The look comes from tokens (CSS custom properties, `read-chart-tokens.ts`),
// read on a theme change only, or from the app's paint function.
import type { CommandResult } from "../commands/command-types.ts";
import type { ChartEngine } from "../engine/chart-engine.ts";
import type {
    ChartView,
    PlotRect,
    SeriesView,
} from "../engine/engine-types.ts";
import type { BarRect } from "../geometry/bar-rects.ts";
import type { SeriesKind } from "../model/chart-types.ts";
import type { ChartModel } from "../model/create-chart-model.ts";
import { backingStore } from "./backing-store.ts";
import { type CanvasHost, canvasHostOf } from "./canvas-host.ts";
import {
    parseCanvasColor,
    type RasterRegion,
    type Rgba,
    rasterSquares,
} from "./raster-points.ts";
import {
    type ChartTokens,
    readChartTokens,
    type SeriesTokens,
} from "./read-chart-tokens.ts";

/** A series' marks as the painter hands them to a paint function, in CSS pixels. */
export interface PaintMark {
    readonly seriesId: string;
    readonly kind: SeriesKind;
    /** the drawn points' pixels, interleaved `[x0, y0, ...]` (`NaN` y: a gap) */
    readonly points: Float32Array;
    readonly length: number;
    /** a bar series' rectangles */
    readonly bars: readonly BarRect[];
    /** the y of the value axis' zero (clamped to its domain): an area's base */
    readonly baseline: number;
    /** the series as the engine computed it */
    readonly series: SeriesView;
}

/** What a paint function knows besides the mark. */
export interface PaintState {
    /** the series' tokens (token mode's look; a paint function may ignore them) */
    readonly tokens: SeriesTokens;
    /** the chart's tokens */
    readonly chartTokens: ChartTokens;
    /** a point of this series is selected */
    readonly selected: boolean;
    /** some point of the chart is selected */
    readonly selecting: boolean;
    readonly plot: PlotRect;
    /** device pixels per CSS pixel */
    readonly pixelRatio: number;
}

/**
 * Draws one series. The context is already in CSS pixels, clipped to the plot, and saved and
 * restored around the call: set any style, draw, and return.
 */
export type PaintFunction = (
    context: CanvasRenderingContext2D,
    mark: PaintMark,
    state: PaintState,
) => void;

/** What the last paints cost (a report for the perf harness, never a gate). */
export interface PaintStats {
    /** the last paint, ms */
    readonly paintMs: number;
    /** points of the last paint written as pixels (token mode's square scatter points) */
    readonly rasterPoints: number;
    /** the last token read, ms */
    readonly tokenMs: number;
    readonly paints: number;
    readonly tokenReads: number;
}

/** The canvas the painter draws on (an `HTMLCanvasElement`, or a stand-in in tests). */
export type PainterCanvas = Element & {
    width: number;
    height: number;
    getContext(type: "2d"): CanvasRenderingContext2D | null;
};

export interface CanvasPainterOptions {
    readonly engine: ChartEngine;
    readonly model: ChartModel;
    readonly canvas: PainterCanvas;
    /** default: the canvas' window */
    readonly host?: CanvasHost;
    /** paint function mode; default: token mode (`paintMark`) */
    readonly paint?: PaintFunction;
    /** only the series of these kinds (the others drawn in SVG); default: every series */
    readonly kind?: SeriesKind | readonly SeriesKind[];
}

/** Every `painter.get` key and its value. */
export interface PainterGetMap {
    tokens: ChartTokens;
    "paint-stats": PaintStats;
}

/**
 * Every `painter.run` action and its payload: repaint now, read the tokens again first, or switch
 * between token mode (no `paint`) and paint function mode.
 */
export interface PainterActionMap {
    repaint: undefined;
    "refresh-tokens": undefined;
    "set-paint": { readonly paint?: PaintFunction | undefined };
}

export type PainterAction = keyof PainterActionMap;

export interface CanvasPainter {
    get<K extends keyof PainterGetMap>(key: K): PainterGetMap[K];
    run<A extends PainterAction>(
        ...args: PainterActionMap[A] extends undefined
            ? [action: A, payload?: undefined]
            : [action: A, payload: PainterActionMap[A]]
    ): CommandResult<null>;
    /** stops listening and leaves the canvas as it is */
    destroy(): void;
}

/** Traces a series' points as one path, a gap (`NaN`) ending a segment. */
function traceLine(
    context: CanvasRenderingContext2D,
    points: Float32Array,
    length: number,
): void {
    let drawing = false;
    for (let i = 0; i < length; i++) {
        const x = points[i * 2] as number;
        const y = points[i * 2 + 1] as number;
        if (Number.isNaN(y) || Number.isNaN(x)) {
            drawing = false;
            continue;
        }
        if (drawing) context.lineTo(x, y);
        else context.moveTo(x, y);
        drawing = true;
    }
}

/** Fills an area under each run of points, down to the baseline. */
function traceArea(
    context: CanvasRenderingContext2D,
    points: Float32Array,
    length: number,
    baseline: number,
): void {
    let first = -1;
    const close = (last: number) => {
        if (first < 0) return;
        context.lineTo(points[last * 2] as number, baseline);
        context.lineTo(points[first * 2] as number, baseline);
        context.closePath();
        first = -1;
    };
    for (let i = 0; i < length; i++) {
        const x = points[i * 2] as number;
        const y = points[i * 2 + 1] as number;
        if (Number.isNaN(y) || Number.isNaN(x)) {
            close(i - 1);
            continue;
        }
        if (first < 0) {
            first = i;
            context.moveTo(x, y);
        } else {
            context.lineTo(x, y);
        }
    }
    close(length - 1);
}

/** Token mode: draws a mark with its series' tokens. */
export function paintMark(
    context: CanvasRenderingContext2D,
    mark: PaintMark,
    state: PaintState,
): void {
    const { tokens } = state;
    if (state.selecting && !state.selected) {
        context.globalAlpha = state.chartTokens.unselectedOpacity;
    }
    context.fillStyle = tokens.color;
    context.strokeStyle = tokens.color;
    context.lineWidth = tokens.lineWidth;
    context.lineJoin = "round";
    context.lineCap = "round";
    switch (mark.kind) {
        case "line":
            context.beginPath();
            traceLine(context, mark.points, mark.length);
            context.stroke();
            return;
        case "area": {
            const alpha = context.globalAlpha;
            context.globalAlpha = alpha * tokens.areaOpacity;
            context.beginPath();
            traceArea(context, mark.points, mark.length, mark.baseline);
            context.fill();
            context.globalAlpha = alpha;
            context.beginPath();
            traceLine(context, mark.points, mark.length);
            context.stroke();
            return;
        }
        case "scatter": {
            const size = tokens.pointSize;
            const half = size / 2;
            const { points, length } = mark;
            context.beginPath();
            if (tokens.pointShape === "circle") {
                for (let i = 0; i < length; i++) {
                    const x = points[i * 2] as number;
                    const y = points[i * 2 + 1] as number;
                    context.moveTo(x + half, y);
                    context.arc(x, y, half, 0, Math.PI * 2);
                }
                context.fill();
                return;
            }
            for (let i = 0; i < length; i++) {
                context.rect(
                    (points[i * 2] as number) - half,
                    (points[i * 2 + 1] as number) - half,
                    size,
                    size,
                );
            }
            context.fill();
            return;
        }
        case "bar":
            for (const rect of mark.bars) {
                context.fillRect(rect.x, rect.y, rect.width, rect.height);
            }
            return;
    }
}

/** The y of zero on a series' value axis, clamped to its domain (an area's base). */
function baselineOf(view: ChartView, series: SeriesView): number {
    const axis = view.axisBy[series.yAxisId];
    if (!axis || axis.scale.kind === "band")
        return view.plot.y + view.plot.height;
    const [d0, d1] = axis.domain;
    return axis.scale.map(
        Math.min(Math.max(0, Math.min(d0, d1)), Math.max(d0, d1)),
    );
}

const NOTHING_RASTERED: ReadonlySet<string> = new Set();

/** Normalized and parsed series colours, per tokens object (read once per theme). */
const parsedColors = new WeakMap<ChartTokens, Map<string, Rgba | null>>();

function colorOf(
    context: CanvasRenderingContext2D,
    tokens: ChartTokens,
    seriesId: string,
): Rgba | undefined {
    let colors = parsedColors.get(tokens);
    if (!colors) {
        colors = new Map();
        parsedColors.set(tokens, colors);
    }
    let color = colors.get(seriesId);
    if (color === undefined) {
        // the context normalizes any CSS colour it accepts (`#rrggbb` or `rgba(...)`)
        context.fillStyle = tokens.series[seriesId]?.color ?? "#000";
        color = parseCanvasColor(context.fillStyle) ?? null;
        colors.set(seriesId, color);
    }
    return color ?? undefined;
}

/**
 * Writes the square scatter points of every visible series into one pixel buffer of the plot and
 * puts it on the canvas; returns the series drawn so. A series whose colour the context does not
 * normalize to RGB, or whose points are circles, is left to the paths.
 */
function rasterScatter(
    context: CanvasRenderingContext2D,
    view: ChartView,
    tokens: ChartTokens,
    scaleX: number,
    scaleY: number,
    opacityOf: (seriesId: string) => number,
    imageOf: (width: number, height: number) => ImageData | undefined,
): ReadonlySet<string> {
    const candidates = view.series.filter((series) => {
        const own = tokens.series[series.seriesId];
        return (
            series.kind === "scatter" &&
            own?.pointShape === "square" &&
            colorOf(context, tokens, series.seriesId) !== undefined
        );
    });
    if (candidates.length === 0) return NOTHING_RASTERED;
    const { plot } = view;
    const x = Math.round(plot.x * scaleX);
    const y = Math.round(plot.y * scaleY);
    const width = Math.round((plot.x + plot.width) * scaleX) - x;
    const height = Math.round((plot.y + plot.height) * scaleY) - y;
    if (width <= 0 || height <= 0) return NOTHING_RASTERED;
    const image = imageOf(width, height);
    if (!image?.data) return NOTHING_RASTERED;
    const region: RasterRegion = { x, y, width, height, pixels: image.data };
    for (const series of candidates) {
        const own = tokens.series[series.seriesId] as SeriesTokens;
        rasterSquares(
            region,
            series.points,
            series.length,
            scaleX,
            scaleY,
            own.pointSize,
            colorOf(context, tokens, series.seriesId) as Rgba,
            opacityOf(series.seriesId),
        );
    }
    context.putImageData(image, x, y);
    return new Set(candidates.map((series) => series.seriesId));
}

const sameKey = (a: readonly unknown[], b: readonly unknown[]) =>
    a.length === b.length &&
    a.every((value, index) => Object.is(value, b[index]));

/** Creates the painter of one canvas, over a chart's engine. */
export function createCanvasPainter(
    options: CanvasPainterOptions,
): CanvasPainter {
    const { engine, model, canvas } = options;
    const host = options.host ?? canvasHostOf(canvas);
    let paint = options.paint ?? paintMark;
    const kinds =
        options.kind === undefined
            ? undefined
            : typeof options.kind === "string"
              ? [options.kind]
              : options.kind;
    /** the last filtered series list, kept while the view's series are the same */
    let filtered: {
        source: readonly SeriesView[];
        series: readonly SeriesView[];
    } = { source: [], series: [] };
    const ofKinds = (
        view: ChartView,
        only: readonly SeriesKind[],
    ): ChartView => {
        if (filtered.source !== view.series) {
            filtered = {
                source: view.series,
                series: view.series.filter((entry) =>
                    only.includes(entry.kind),
                ),
            };
        }
        return { ...view, series: filtered.series };
    };
    let tokens: ChartTokens | undefined;
    let tokenIds = "";
    // the raster buffer, kept while the plot's size holds: a gesture paints every frame, and a
    // new buffer per frame (a megabyte or more) is garbage the collector pays for mid-gesture
    let image: ImageData | undefined;
    const imageOf = (
        context: CanvasRenderingContext2D,
        width: number,
        height: number,
    ) => {
        if (image && image.width === width && image.height === height) {
            image.data.fill(0);
            return image;
        }
        image = context.createImageData?.(width, height);
        return image;
    };
    let painted: readonly unknown[] = [];
    let force = 0;
    let stats: PaintStats = {
        paintMs: 0,
        rasterPoints: 0,
        tokenMs: 0,
        paints: 0,
        tokenReads: 0,
    };

    const readTokens = (seriesIds: readonly string[]) => {
        const started = host.now();
        tokens = readChartTokens(host.readStyle(canvas), seriesIds);
        tokenIds = seriesIds.join("\u0000");
        stats = {
            ...stats,
            tokenMs: host.now() - started,
            tokenReads: stats.tokenReads + 1,
        };
        return tokens;
    };

    /** Paints when anything drawn changed since the last paint. */
    const paintIfChanged = () => {
        const all = engine.get("view");
        const view = kinds ? ofKinds(all, kinds) : all;
        const ids = model.get("chart-state").series.map((entry) => entry.id);
        const current =
            tokens && tokenIds === ids.join("\u0000")
                ? tokens
                : readTokens(ids);
        const selection = model.get("selection");
        const selectedIds = [
            ...new Set(selection.map((point) => point.seriesId)),
        ].join("\u0000");
        const pixelRatio = host.pixelRatio();
        const key = [
            view.series,
            view.plot,
            view.width,
            view.height,
            pixelRatio,
            current,
            selection.length > 0,
            selectedIds,
            paint,
            force,
        ];
        if (sameKey(key, painted)) return;
        painted = key;

        const started = host.now();
        const store = backingStore(view.width, view.height, pixelRatio);
        if (canvas.width !== store.width) canvas.width = store.width;
        if (canvas.height !== store.height) canvas.height = store.height;
        const context = canvas.getContext("2d");
        if (!context) return;
        context.setTransform(1, 0, 0, 1, 0, 0);
        context.clearRect(0, 0, store.width, store.height);
        if (view.width <= 0 || view.height <= 0) return;
        context.setTransform(store.scaleX, 0, 0, store.scaleY, 0, 0);
        const { plot } = view;
        context.save();
        context.beginPath();
        context.rect(plot.x, plot.y, plot.width, plot.height);
        context.clip();
        const selecting = selection.length > 0;
        const selected = new Set(selection.map((point) => point.seriesId));
        const opacityOf = (seriesId: string) =>
            selecting && !selected.has(seriesId)
                ? current.unselectedOpacity
                : 1;
        // token mode: square scatter points as pixels, under every other mark
        const rastered =
            paint === paintMark
                ? rasterScatter(
                      context,
                      view,
                      current,
                      store.scaleX,
                      store.scaleY,
                      opacityOf,
                      (width, height) => imageOf(context, width, height),
                  )
                : NOTHING_RASTERED;
        for (const series of view.series) {
            const seriesTokens = current.series[series.seriesId];
            if (!seriesTokens || rastered.has(series.seriesId)) continue;
            context.save();
            paint(
                context,
                {
                    seriesId: series.seriesId,
                    kind: series.kind,
                    points: series.points,
                    length: series.length,
                    bars: series.bars,
                    baseline: baselineOf(view, series),
                    series,
                },
                {
                    tokens: seriesTokens,
                    chartTokens: current,
                    selected: selected.has(series.seriesId),
                    selecting,
                    plot,
                    pixelRatio,
                },
            );
            context.restore();
        }
        let rasterPoints = 0;
        for (const series of view.series) {
            if (rastered.has(series.seriesId)) rasterPoints += series.length;
        }
        context.restore();
        stats = {
            ...stats,
            paintMs: host.now() - started,
            rasterPoints,
            paints: stats.paints + 1,
        };
    };

    // The engine's changes are painted at once, in the listener: a gesture step is committed in
    // the engine's frame, and the SVG overlay commits in the same frame, so the marks and the
    // overlay never stand a frame apart (docs/decisions.md). A change that does not touch the
    // drawing (a hover) is skipped by the key.
    const stopEngine = engine.subscribe((change) => {
        if (change === "view") paintIfChanged();
    });
    let frame: number | undefined;
    const onFrame = () => {
        frame = undefined;
        paintIfChanged();
    };
    /** a change from the page (the theme, the pixel ratio): painted on the next frame */
    const schedule = () => {
        frame ??= host.requestFrame(onFrame);
    };
    const stopRatio = host.observePixelRatio(schedule);
    const stopTheme = host.observeTheme(() => {
        tokens = undefined;
        schedule();
    });
    paintIfChanged();

    return {
        get: ((key: keyof PainterGetMap) => {
            switch (key) {
                case "tokens":
                    return (
                        tokens ??
                        readTokens(
                            model
                                .get("chart-state")
                                .series.map((entry) => entry.id),
                        )
                    );
                case "paint-stats":
                    return stats;
                default:
                    return undefined;
            }
        }) as CanvasPainter["get"],
        run: ((action: PainterAction, payload?: unknown) => {
            switch (action) {
                case "set-paint":
                    paint =
                        (payload as PainterActionMap["set-paint"] | undefined)
                            ?.paint ?? paintMark;
                    paintIfChanged();
                    return { ok: true, value: null };
                case "refresh-tokens":
                    tokens = undefined;
                    force += 1;
                    paintIfChanged();
                    return { ok: true, value: null };
                case "repaint":
                    force += 1;
                    paintIfChanged();
                    return { ok: true, value: null };
                default:
                    return {
                        ok: false,
                        error: {
                            code: "unknown_command",
                            message: `No painter action "${action as string}"`,
                        },
                    };
            }
        }) as CanvasPainter["run"],
        destroy: () => {
            stopEngine();
            stopRatio();
            stopTheme();
            if (frame !== undefined) host.cancelFrame(frame);
            frame = undefined;
        },
    };
}
