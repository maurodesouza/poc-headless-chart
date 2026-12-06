// The canvas renderer: a second renderer of the engine's view (AGENTS.md rule 1). It draws the
// view's marks (lines, areas, scatter points, bars) to a 2D context in the view's own CSS pixel
// coordinates, so they land where the SVG renderer would draw them. Everything interactive or
// textual (axes, crosshair, tooltip, hovered and selected points, focus) stays in the SVG/DOM
// layer over it. Framework-free: the painter subscribes to the engine itself and never waits for
// a framework render. The look comes from tokens (CSS custom properties, `read-chart-tokens.ts`),
// read on a theme change only, or from the app's paint function.
//
// Its frame pipeline (docs/decisions.md, Epic C): during a zoom or pan gesture a step is first
// drawn as the last exact frame scaled and moved (the preview: one `drawImage`, exact in position
// for linear and time axes), and painted exactly again when the preview drifts too far or two
// frames after the gesture's last step; dense square points are aggregated per device pixel
// (level of detail) and round ones stamped from a mask; downsampled lines are filled as their
// per-column envelope instead of stroked.
//
// A big scatter (Epic E, F) takes its own path: exact frames painted a chunk at a time, gesture
// steps drawn from real points through the scatter index (`gesture-scatter.ts`), and the exact
// frame blended in when the gesture rests. A view with scatter points never previews a picture
// scaled up: a point would grow past its size (Epic F).
import type { CommandResult } from "../commands/command-types.ts";
import type { ChartData } from "../data/create-chart-data.ts";
import type { DensityGrid } from "../density/density-grid.ts";
import type { ChartEngine } from "../engine/chart-engine.ts";
import type {
    ChartView,
    PlotRect,
    SeriesView,
} from "../engine/engine-types.ts";
import { backingStore } from "../geometry/backing-store.ts";
import type { BarRect } from "../geometry/bar-rects.ts";
import type { SeriesKind } from "../model/chart-types.ts";
import type { ChartModel } from "../model/create-chart-model.ts";
import { type AxisLine, axisLine } from "./axis-line.ts";
import {
    type CanvasHost,
    canvasHostOf,
    type OffPageCanvas,
} from "./canvas-host.ts";
import {
    createStepCache,
    type ScatterStep,
    scatterStep,
} from "./gesture-scatter.ts";
import {
    CHUNK_BUDGET_MS,
    createPyramidCache,
    PROGRESSIVE_POINTS,
    type ProgressiveFrame,
    planScatter,
    pyramidFrame,
    type ScatterPlan,
    startProgressiveFrame,
} from "./progressive-scatter.ts";
import {
    parseCanvasColor,
    type RasterRegion,
    type Rgba,
    rasterDensity,
} from "./raster-points.ts";
import { rasterScatterLayers } from "./raster-scatter-layers.ts";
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
    /** the last paint (exact or preview), ms */
    readonly paintMs: number;
    /** points of the last exact paint written as pixels (token mode's scatter points) */
    readonly rasterPoints: number;
    /** device pixels the last exact paint's level of detail drew points in (0: none) */
    readonly densityCells: number;
    /** the last token read, ms */
    readonly tokenMs: number;
    /** paints, previews included */
    readonly paints: number;
    /** paints that were previews (the last exact frame transformed, or a pyramid frame) */
    readonly previews: number;
    /** previews drawn from the density pyramid (big scatter, Epic E) */
    readonly pyramidFrames: number;
    /** gesture steps that drew every point in view, exactly (big scatter, Epic F) */
    readonly exactSteps: number;
    /** gesture steps that drew a uniform sample of the points in view (Epic F) */
    readonly sampledSteps: number;
    /** gesture steps taken before the scatter index was ready: Epic E's steps (Epic F) */
    readonly fallbackSteps: number;
    /** points the last exact or sampled step went through */
    readonly stepPoints: number;
    /** points every exact and sampled step went through, together */
    readonly stepPointsTotal: number;
    /** the last step's sample level (0: every point; k: about one point in 2^k) */
    readonly sampleLevel: number;
    /** the points a step may draw (its budget) */
    readonly stepBudget: number;
    /** the scatter index and its sample order are ready: steps draw real points */
    readonly stepsReady: boolean;
    /** the exact frame is blending in over the gesture's last step */
    readonly blending: boolean;
    /** exact frames that blended in */
    readonly blends: number;
    /** the last paint was a preview */
    readonly previewing: boolean;
    /** an exact frame is being painted a chunk at a time (big scatter, Epic E) */
    readonly pending: boolean;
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
    /**
     * During a zoom or pan gesture, draw each step as the last exact frame transformed and paint
     * exactly when it drifts or the gesture rests (needs `host.createCanvas`); default true.
     */
    readonly preview?: boolean;
    /**
     * Token mode: when opaque square points outnumber the plot's device pixels, aggregate them per
     * pixel and paint the pixels (the same picture); default true.
     */
    readonly levelOfDetail?: boolean;
    /**
     * The chart's data store. With it, token mode paints big scatter series progressively (Epic
     * E): the exact frame a chunk of points at a time across frames, from the stored values; a
     * gesture step is the last picture transformed (as `preview`) while it stays close, and past
     * that a frame from a density pyramid built in idle time, which then becomes the picture.
     */
    readonly data?: ChartData;
    /**
     * From how many points (every series opaque squares of one size) the progressive path is
     * taken; default 2 000 000; `false`: never. Needs `data`.
     */
    readonly progressive?: number | false;
    /**
     * The points a gesture step of a dense scatter may draw (Epic F). By default, what the steps
     * go through in half the exact frame's per-frame budget (`CHUNK_BUDGET_MS`), as measured.
     */
    readonly stepPoints?: number;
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

/**
 * The highest point (least y) a segment stroked `r` wide with round ends and joins reaches over
 * the columns `[a, b]`: `+Infinity` when it does not reach them. The stroke is the segment's
 * capsule; its top over a band beside the columns is convex in the distance, so its least value
 * is at the stationary point clamped to the band.
 */
function capsuleTop(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    a: number,
    b: number,
    r: number,
): number {
    if (x1 < a - r || x0 > b + r) return Number.POSITIVE_INFINITY;
    const slope = x1 > x0 ? (y1 - y0) / (x1 - x0) : 0;
    const yAt = (x: number) =>
        x1 > x0 ? y0 + slope * (x - x0) : Math.min(y0, y1);
    let best = Number.POSITIVE_INFINITY;
    const from = Math.max(a, x0);
    const to = Math.min(b, x1);
    if (from <= to) best = Math.min(yAt(from), yAt(to)) - r;
    // beside the columns, at a distance d from their edge: y(edge ± d) − √(r² − d²)
    const band = (lo: number, hi: number, edge: number, side: number) => {
        if (lo > hi) return;
        const near = side < 0 ? edge - hi : lo - edge;
        const far = side < 0 ? edge - lo : hi - edge;
        const k = side * slope;
        const stationary = k < 0 ? (-k * r) / Math.sqrt(1 + k * k) : 0;
        const d = Math.min(far, Math.max(near, stationary));
        const top =
            yAt(edge + side * d) - Math.sqrt(Math.max(0, r * r - d * d));
        if (top < best) best = top;
    };
    band(Math.max(a - r, x0), Math.min(a, x1), a, -1);
    band(Math.max(b, x0), Math.min(b + r, x1), b, 1);
    return best;
}

/** Sample columns per device pixel column of a line's envelope (its anti-aliasing across). */
const ENVELOPE_SAMPLES = 2;

/**
 * A downsampled line as the ink its stroke leaves, to be filled: in each device pixel column, the
 * stretches the stroke covers along the column's centre line (each segment as a capsule of the
 * line width: round ends and joins, as the SVG renderer strokes it), merged where they overlap and
 * traced as rectangles one device pixel wide. The
 * same ink as stroking the min-max zigzag, for a fraction of the cost: a wide stroke of thousands
 * of joins is the canvas' most expensive path to rasterize, on the main thread.
 */
function traceEnvelope(
    context: CanvasRenderingContext2D,
    points: Float32Array,
    length: number,
    halfWidth: number,
    ratio: number,
): void {
    const unit = 1 / (ratio * ENVELOPE_SAMPLES);
    const r = halfWidth;
    /** per column (by index), the stretch still growing: its top and bottom */
    const tops = new Map<number, number>();
    const bottoms = new Map<number, number>();
    const emit = (k: number) => {
        const top = tops.get(k) as number;
        context.rect(k * unit, top, unit, (bottoms.get(k) as number) - top);
    };
    /** Adds one segment's capsule to the columns it reaches. */
    const add = (x0: number, y0: number, x1: number, y1: number) => {
        const [ax, ay, bx, by] = x0 <= x1 ? [x0, y0, x1, y1] : [x1, y1, x0, y0];
        const from = Math.floor((ax - r) / unit);
        const to = Math.floor((bx + r) / unit);
        for (let k = from; k <= to; k++) {
            // the stroke along the column's centre line: what a pixel centre there samples
            const centre = (k + 0.5) * unit;
            const top = capsuleTop(ax, ay, bx, by, centre, centre, r);
            if (!Number.isFinite(top)) continue;
            const bottom = -capsuleTop(ax, -ay, bx, -by, centre, centre, r);
            const openTop = tops.get(k);
            const openBottom = bottoms.get(k);
            if (
                openTop === undefined ||
                openBottom === undefined ||
                top > openBottom ||
                bottom < openTop
            ) {
                // a stretch apart from the open one: the open one is done
                if (openTop !== undefined) emit(k);
                tops.set(k, top);
                bottoms.set(k, bottom);
            } else {
                if (top < openTop) tops.set(k, top);
                if (bottom > openBottom) bottoms.set(k, bottom);
            }
        }
        // columns left behind are done
        for (const k of tops.keys()) {
            if (k >= from) continue;
            emit(k);
            tops.delete(k);
            bottoms.delete(k);
        }
    };
    let previousX = Number.NaN;
    let previousY = Number.NaN;
    for (let i = 0; i < length; i++) {
        const x = points[i * 2] as number;
        const y = points[i * 2 + 1] as number;
        if (Number.isNaN(x) || Number.isNaN(y)) {
            previousX = previousY = Number.NaN;
            continue;
        }
        if (Number.isNaN(previousX)) add(x, y, x, y);
        else add(previousX, previousY, x, y);
        previousX = x;
        previousY = y;
    }
    for (const k of tops.keys()) emit(k);
}

/** Strokes a line, or fills its envelope when it is downsampled (`traceEnvelope`). */
function drawLine(
    context: CanvasRenderingContext2D,
    mark: PaintMark,
    lineWidth: number,
    pixelRatio: number,
): void {
    context.beginPath();
    if (mark.series.downsampled) {
        traceEnvelope(
            context,
            mark.points,
            mark.length,
            lineWidth / 2,
            pixelRatio,
        );
        context.fill();
        return;
    }
    traceLine(context, mark.points, mark.length);
    context.stroke();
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
            drawLine(context, mark, tokens.lineWidth, state.pixelRatio);
            return;
        case "area": {
            const alpha = context.globalAlpha;
            context.globalAlpha = alpha * tokens.areaOpacity;
            context.beginPath();
            traceArea(context, mark.points, mark.length, mark.baseline);
            context.fill();
            context.globalAlpha = alpha;
            drawLine(context, mark, tokens.lineWidth, state.pixelRatio);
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

/** What `rasterScatter` drew. */
interface Rastered {
    readonly series: ReadonlySet<string>;
    readonly points: number;
    readonly densityCells: number;
}

const NOTHING: Rastered = {
    series: NOTHING_RASTERED,
    points: 0,
    densityCells: 0,
};

/** The buffers rasterScatter keeps between paints of one size. */
interface RasterBuffers {
    image: (width: number, height: number) => ImageData | undefined;
    grid?: DensityGrid;
}

/**
 * Writes the scatter points of every visible series into one pixel buffer of the plot and puts it
 * on the canvas; returns what it drew. Square points are written as pixels, round ones stamped
 * from a coverage mask; when every series is opaque squares of one size and the points outnumber
 * the plot's device pixels, they are aggregated per pixel first (level of detail). A series whose
 * colour the context does not normalize to RGB is left to the paths.
 */
function rasterScatter(
    context: CanvasRenderingContext2D,
    view: ChartView,
    tokens: ChartTokens,
    scaleX: number,
    scaleY: number,
    opacityOf: (seriesId: string) => number,
    buffers: RasterBuffers,
    levelOfDetail: boolean,
): Rastered {
    const candidates = view.series.filter(
        (series) =>
            series.kind === "scatter" &&
            tokens.series[series.seriesId] !== undefined &&
            colorOf(context, tokens, series.seriesId) !== undefined,
    );
    if (candidates.length === 0) return NOTHING;
    const { plot } = view;
    const x = Math.round(plot.x * scaleX);
    const y = Math.round(plot.y * scaleY);
    const width = Math.round((plot.x + plot.width) * scaleX) - x;
    const height = Math.round((plot.y + plot.height) * scaleY) - y;
    if (width <= 0 || height <= 0) return NOTHING;
    const image = buffers.image(width, height);
    if (!image?.data) return NOTHING;
    const region: RasterRegion = { x, y, width, height, pixels: image.data };
    const own = (series: SeriesView) =>
        tokens.series[series.seriesId] as SeriesTokens;
    let points = 0;
    for (const series of candidates) points += series.length;
    const { grid, densityCells } = rasterScatterLayers(
        region,
        candidates.map((series) => ({
            points: series.points,
            length: series.length,
            color: colorOf(context, tokens, series.seriesId) as Rgba,
            opacity: opacityOf(series.seriesId),
            size: own(series).pointSize,
            shape: own(series).pointShape,
        })),
        scaleX,
        scaleY,
        levelOfDetail,
        buffers.grid,
    );
    buffers.grid = grid;
    context.putImageData(image, x, y);
    return {
        series: new Set(candidates.map((series) => series.seriesId)),
        points,
        densityCells,
    };
}

const sameKey = (a: readonly unknown[], b: readonly unknown[]) =>
    a.length === b.length &&
    a.every((value, index) => Object.is(value, b[index]));

/** A preview's transform, CSS pixels: new = s × old + t on each axis. */
interface PreviewTransform {
    readonly sx: number;
    readonly tx: number;
    readonly sy: number;
    readonly ty: number;
}

/** How far a preview may drift from its exact frame before the painter paints exactly again. */
const PREVIEW_SCALE = 1.25;
/** The least share of the plot the transformed exact frame must still cover. */
const PREVIEW_COVERAGE = 0.85;

/** The same transform on every axis of one dimension, or undefined. */
function dimensionTransform(
    view: ChartView,
    axisIds: readonly string[],
    exact: ReadonlyMap<string, AxisLine>,
): { s: number; t: number } | undefined {
    let result: { s: number; t: number } | undefined;
    for (const axisId of axisIds) {
        const axis = view.axisBy[axisId];
        const now = axis && axisLine(axis);
        const then = exact.get(axisId);
        if (!now || !then) return undefined;
        const s = now.a / then.a;
        const t = now.p0 + now.a * (then.d0 - now.d0) - s * then.p0;
        if (!Number.isFinite(s) || !Number.isFinite(t)) return undefined;
        if (
            result &&
            (Math.abs(result.s - s) > 1e-9 * Math.abs(s) ||
                Math.abs(result.t - t) > 1e-6)
        ) {
            return undefined;
        }
        result = { s, t };
    }
    return result;
}

/** The share of [start, start + length] the transformed span still covers. */
function covered(start: number, length: number, s: number, t: number) {
    const a = s * start + t;
    const b = s * (start + length) + t;
    const from = Math.max(start, Math.min(a, b));
    const to = Math.min(start + length, Math.max(a, b));
    return length > 0 ? Math.max(0, to - from) / length : 0;
}

/** A preview that scales a scatter view's picture up: its points would grow past their size. */
function enlargesPoints(view: ChartView, transform: PreviewTransform): boolean {
    return (
        (transform.sx > 1 + 1e-9 || transform.sy > 1 + 1e-9) &&
        view.series.some((series) => series.kind === "scatter")
    );
}

/** A first guess of the points a step goes through per ms, until one is measured. */
const FIRST_RATE = 10_000;
/** The least a measure must last to count, ms (shorter ones are the clock's noise). */
const MEASURE_MIN_MS = 1;
/**
 * A step's time for its points, ms: half a chunk's, as the rest of the step (the plot's pixels
 * written and put) costs about as much again.
 */
const STEP_BUDGET_MS = CHUNK_BUDGET_MS / 2;
/** The least a step may draw, whatever the measure. */
const MIN_STEP_POINTS = 5_000;
/** How long the exact frame takes to blend in over a sampled step, ms. */
const BLEND_MS = 150;

/** Creates the painter of one canvas, over a chart's engine. */
export function createCanvasPainter(
    options: CanvasPainterOptions,
): CanvasPainter {
    const { engine, model, canvas } = options;
    const host = options.host ?? canvasHostOf(canvas);
    let paint = options.paint ?? paintMark;
    const levelOfDetail = options.levelOfDetail ?? true;
    const { data } = options;
    const progressiveFrom =
        options.progressive === false
            ? Number.POSITIVE_INFINITY
            : (options.progressive ?? PROGRESSIVE_POINTS);
    const previews =
        (options.preview ?? true) && host.createCanvas !== undefined;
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
    let context2d: CanvasRenderingContext2D | null = null;
    const buffers: RasterBuffers = {
        image: (width, height) => {
            if (image && image.width === width && image.height === height) {
                image.data.fill(0);
                return image;
            }
            image = context2d?.createImageData?.(width, height);
            return image;
        },
    };
    let painted: readonly unknown[] = [];
    let force = 0;
    let stats: PaintStats = {
        paintMs: 0,
        rasterPoints: 0,
        densityCells: 0,
        tokenMs: 0,
        paints: 0,
        previews: 0,
        pyramidFrames: 0,
        exactSteps: 0,
        sampledSteps: 0,
        fallbackSteps: 0,
        stepPoints: 0,
        stepPointsTotal: 0,
        sampleLevel: 0,
        stepBudget: 0,
        stepsReady: false,
        blending: false,
        blends: 0,
        previewing: false,
        pending: false,
        tokenReads: 0,
    };
    /**
     * the last exact frame, copied off the page, and the axes it was drawn with (on the big
     * scatter path, a pyramid frame during a gesture: the picture the next steps transform)
     */
    let exact:
        | {
              surface: OffPageCanvas;
              axes: Map<string, AxisLine>;
              xAxisIds: readonly string[];
              yAxisIds: readonly string[];
          }
        | undefined;
    let previewedSince = false;
    let refineFrame: number | undefined;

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

    /** Keeps a copy of the frame just painted, for the previews that follow it. */
    const keepExact = (view: ChartView) => {
        if (!previews || !host.createCanvas) return;
        const xAxisIds = [
            ...new Set(view.series.map((series) => series.xAxisId)),
        ];
        const yAxisIds = [
            ...new Set(view.series.map((series) => series.yAxisId)),
        ];
        const axes = new Map<string, AxisLine>();
        for (const axisId of [...xAxisIds, ...yAxisIds]) {
            const axis = view.axisBy[axisId];
            const line = axis && axisLine(axis);
            if (!line) {
                exact = undefined;
                return;
            }
            axes.set(axisId, line);
        }
        let surface = exact?.surface;
        if (!surface) {
            surface = host.createCanvas(canvas.width, canvas.height);
        }
        if (surface.width !== canvas.width) surface.width = canvas.width;
        if (surface.height !== canvas.height) surface.height = canvas.height;
        const copy = surface.getContext("2d");
        if (!copy) {
            exact = undefined;
            return;
        }
        copy.setTransform(1, 0, 0, 1, 0, 0);
        copy.clearRect(0, 0, surface.width, surface.height);
        copy.drawImage(canvas as unknown as CanvasImageSource, 0, 0);
        exact = { surface, axes, xAxisIds, yAxisIds };
    };

    /** The transform from the last exact frame to `view`, while a preview may stand for it. */
    const previewOf = (
        view: ChartView,
        /** any transform at all, however far it drifted (no other picture to show) */
        loose = false,
    ): PreviewTransform | undefined => {
        if (!exact || view.series.length === 0) return undefined;
        if (!(engine.is("zooming") || engine.is("panning"))) return undefined;
        const xAxisIds = [
            ...new Set(view.series.map((series) => series.xAxisId)),
        ];
        const yAxisIds = [
            ...new Set(view.series.map((series) => series.yAxisId)),
        ];
        if (
            !sameKey(xAxisIds, exact.xAxisIds) ||
            !sameKey(yAxisIds, exact.yAxisIds)
        ) {
            return undefined;
        }
        const x = dimensionTransform(view, xAxisIds, exact.axes);
        const y = dimensionTransform(view, yAxisIds, exact.axes);
        if (!x || !y) return undefined;
        const { plot } = view;
        if (loose) return { sx: x.s, tx: x.t, sy: y.s, ty: y.t };
        const drift = (s: number) => s > PREVIEW_SCALE || s < 1 / PREVIEW_SCALE;
        if (drift(x.s) || drift(y.s)) return undefined;
        const coverage =
            covered(plot.x, plot.width, x.s, x.t) *
            covered(plot.y, plot.height, y.s, y.t);
        if (coverage < PREVIEW_COVERAGE) return undefined;
        return { sx: x.s, tx: x.t, sy: y.s, ty: y.t };
    };

    const scheduleRefine = () => {
        refineFrame ??= host.requestFrame(onRefine);
    };
    /** Paints exactly once a whole frame passed with no preview (the gesture rests or ended). */
    const onRefine = () => {
        refineFrame = undefined;
        if (previewedSince) {
            previewedSince = false;
            scheduleRefine();
            return;
        }
        if (stats.previewing) {
            force += 1;
            paintIfChanged(true, true);
        }
    };

    // ---- big scatter (Epic E): progressive exact frames, pyramid gesture frames ----
    let job:
        | {
              readonly frame: ProgressiveFrame;
              readonly view: ChartView;
              /** no picture of this view to keep meanwhile: show the points as they come */
              readonly partial: boolean;
              readonly started: number;
          }
        | undefined;
    let jobFrame: number | undefined;
    /** the pyramid frames' own grid (the exact frame's is `buffers.grid`) */
    let pyramidBuffer: DensityGrid | undefined;
    // a gesture under way switches to pyramid frames at its first step after the pyramid is built
    const pyramids = createPyramidCache(host);
    const cancelJob = () => {
        if (jobFrame !== undefined) host.cancelFrame(jobFrame);
        jobFrame = undefined;
        job = undefined;
    };

    // ---- gesture steps from real points (Epic F) ----
    /** the scatter indexes in sample order, prepared in idle time */
    const steps = createStepCache(host, () => {
        stats = { ...stats, stepsReady: true };
    });
    /** the steps' own grid */
    let stepBuffer: DensityGrid | undefined;
    /** the last step's sample level, kept while it still fits (a stable sample) */
    let lastLevel = 0;
    /** the picture on screen is a sampled step */
    let sampledOnScreen = false;
    /** points a step goes through per ms, as measured (a first guess until then) */
    let rate = FIRST_RATE;
    const measured = (points: number, ms: number) => {
        if (ms < MEASURE_MIN_MS || points <= 0) return;
        rate = rate * 0.7 + (points / ms) * 0.3;
    };
    const stepBudget = () =>
        options.stepPoints ??
        Math.max(MIN_STEP_POINTS, Math.round(rate * STEP_BUDGET_MS));

    /**
     * Draws a step of the plan's view from its points, when the indexes are ready: an exact step
     * is the exact frame itself; a sampled one previews until the exact frame. Undefined when not
     * ready (the caller falls back to Epic E's steps).
     */
    const drawStep = (
        view: ChartView,
        plan: ScatterPlan,
        context: CanvasRenderingContext2D,
        scaleX: number,
        scaleY: number,
        started: number,
        /** a gesture's step: the exact frame follows when it rests (otherwise one is under way) */
        gesture: boolean,
    ): ScatterStep | undefined => {
        const indexes = steps.get(plan);
        if (!indexes) return undefined;
        const budget = stepBudget();
        const from = host.now();
        const step = scatterStep(
            view,
            plan,
            indexes,
            scaleX,
            scaleY,
            budget,
            lastLevel,
            stepBuffer,
        );
        if (!step) return undefined;
        // only a step its budget held tells the rate (a deep one is mostly fixed costs)
        if (step.points >= budget / 2) measured(step.points, host.now() - from);
        stepBuffer = step.grid;
        lastLevel = step.level;
        putDensity(context, plan, step.grid);
        const exactStep = step.kind === "exact";
        sampledOnScreen = !exactStep;
        if (exactStep) {
            // the exact frame's very grid: nothing to refine
            keepExact(view);
        } else if (gesture) {
            previewedSince = true;
            scheduleRefine();
        }
        stats = {
            ...stats,
            paintMs: host.now() - started,
            rasterPoints: exactStep ? step.points : stats.rasterPoints,
            densityCells: exactStep ? step.grid.occupied : stats.densityCells,
            paints: stats.paints + 1,
            previews: exactStep ? stats.previews : stats.previews + 1,
            exactSteps: stats.exactSteps + (exactStep ? 1 : 0),
            sampledSteps: stats.sampledSteps + (exactStep ? 0 : 1),
            stepPoints: step.points,
            stepPointsTotal: stats.stepPointsTotal + step.points,
            sampleLevel: step.level,
            stepBudget: budget,
            stepsReady: true,
            previewing: !exactStep,
            pending: false,
        };
        return step;
    };

    // ---- the exact frame blending in over a sampled step (Epic F) ----
    /** the picture on screen when the exact frame came (the blend's start) */
    let blendFrom: OffPageCanvas | undefined;
    let blendFrame: number | undefined;
    const cancelBlend = () => {
        if (blendFrame !== undefined) host.cancelFrame(blendFrame);
        blendFrame = undefined;
        if (stats.blending) stats = { ...stats, blending: false };
    };
    /** Copies the canvas, before the exact frame lands on it; false when it cannot blend. */
    const holdForBlend = (): boolean => {
        if (!previews || !host.createCanvas || host.reducedMotion?.()) {
            return false;
        }
        blendFrom ??= host.createCanvas(canvas.width, canvas.height);
        if (blendFrom.width !== canvas.width) blendFrom.width = canvas.width;
        if (blendFrom.height !== canvas.height)
            blendFrom.height = canvas.height;
        const copy = blendFrom.getContext("2d");
        if (!copy) return false;
        copy.setTransform(1, 0, 0, 1, 0, 0);
        copy.clearRect(0, 0, blendFrom.width, blendFrom.height);
        copy.drawImage(canvas as unknown as CanvasImageSource, 0, 0);
        return true;
    };
    /**
     * The exact frame is on the canvas and kept (`keepExact`): puts the held picture back and
     * fades the exact one in over it, a frame at a time; `final` puts the exact frame itself.
     */
    const startBlend = (
        context: CanvasRenderingContext2D,
        final: () => void,
    ) => {
        const from = blendFrom;
        const to = exact?.surface;
        if (!from || !to) return;
        const draw = (alpha: number) => {
            context.setTransform(1, 0, 0, 1, 0, 0);
            context.clearRect(0, 0, canvas.width, canvas.height);
            context.globalAlpha = 1;
            context.drawImage(from as unknown as CanvasImageSource, 0, 0);
            context.globalAlpha = alpha;
            context.drawImage(to as unknown as CanvasImageSource, 0, 0);
            context.globalAlpha = 1;
        };
        const startedAt = host.now();
        draw(0);
        const next = () => {
            blendFrame = undefined;
            const t = (host.now() - startedAt) / BLEND_MS;
            if (t >= 1) {
                context.setTransform(1, 0, 0, 1, 0, 0);
                context.clearRect(0, 0, canvas.width, canvas.height);
                final();
                stats = { ...stats, blending: false };
                return;
            }
            draw(t);
            blendFrame = host.requestFrame(next);
        };
        stats = { ...stats, blending: true, blends: stats.blends + 1 };
        blendFrame = host.requestFrame(next);
    };

    /** Writes a density grid of the plan's region on the canvas (cleared first). */
    const putDensity = (
        context: CanvasRenderingContext2D,
        plan: ScatterPlan,
        grid: DensityGrid,
    ) => {
        const { region } = plan;
        context2d = context;
        const image = buffers.image(region.width, region.height);
        if (!image?.data) return;
        rasterDensity({ ...region, pixels: image.data }, grid, plan.colors);
        context.setTransform(1, 0, 0, 1, 0, 0);
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.putImageData(image, region.x, region.y);
    };

    /** Adds a chunk of points to the exact frame; puts it when complete. */
    const runJob = () => {
        jobFrame = undefined;
        const current = job;
        const context = canvas.getContext("2d");
        if (!current || !context) return;
        const started = host.now();
        const done = current.frame.step(
            () => host.now() - started >= CHUNK_BUDGET_MS,
        );
        const grid = current.frame.grid();
        buffers.grid = grid;
        if (done) {
            job = undefined;
            sampledOnScreen = false;
            // over a step's picture (a sample, a pyramid frame), the exact frame blends in
            const blend =
                stats.previewing && !current.partial && holdForBlend();
            putDensity(context, current.frame.plan, grid);
            keepExact(current.view);
            if (blend) {
                const { plan } = current.frame;
                const finished = image;
                startBlend(context, () => {
                    if (finished) {
                        context.putImageData(
                            finished,
                            plan.region.x,
                            plan.region.y,
                        );
                    }
                });
            }
            stats = {
                ...stats,
                paintMs: host.now() - current.started,
                rasterPoints: current.frame.plan.points,
                densityCells: grid.occupied,
                paints: stats.paints + 1,
                previewing: false,
                pending: false,
            };
            return;
        }
        if (current.partial) {
            putDensity(context, current.frame.plan, grid);
            let points = 0;
            for (let i = 0; i < grid.count.length; i++)
                points += grid.count[i] as number;
            stats = {
                ...stats,
                rasterPoints: points,
                paints: stats.paints + 1,
            };
        }
        jobFrame = host.requestFrame(runJob);
    };

    /**
     * The big-scatter path of a paint; true when it took the paint. A gesture step is drawn from
     * the points in view (`drawStep`: all of them, or a sample); before the scatter index is ready
     * it is Epic E's step: the last picture transformed while it is close, else a pyramid frame
     * (kept as the picture to move), else the last picture transformed however far. Anything else
     * starts the exact frame, a chunk at a time.
     */
    const paintBig = (
        view: ChartView,
        current: ChartTokens,
        opacityOf: (seriesId: string) => number,
        gestureStep: boolean,
        /** the exact frame of a view already previewed on screen (the gesture rests) */
        settling: boolean,
    ): boolean => {
        if (!data || paint !== paintMark || !levelOfDetail) {
            cancelJob();
            return false;
        }
        const pixelRatio = host.pixelRatio();
        const store = backingStore(view.width, view.height, pixelRatio);
        const probe = canvas.getContext("2d");
        if (!probe) {
            cancelJob();
            return false;
        }
        const plan = planScatter(
            view,
            data,
            current,
            (seriesId) => colorOf(probe, current, seriesId),
            opacityOf,
            store.scaleX,
            store.scaleY,
            progressiveFrom,
        );
        if (!plan) {
            // no longer big: neither the job nor the pyramid (and the values it holds) stay
            cancelJob();
            pyramids.destroy();
            pyramidBuffer = undefined;
            return false;
        }
        const started = host.now();
        const resized =
            canvas.width !== store.width || canvas.height !== store.height;
        if (gestureStep && !resized) {
            cancelJob();
            if (
                drawStep(
                    view,
                    plan,
                    probe,
                    store.scaleX,
                    store.scaleY,
                    started,
                    true,
                )
            ) {
                return true;
            }
            // not ready yet (Epic E): close to the last picture, that picture scaled and moved
            // (a draw, whatever the volume); past it, a pyramid frame, which then becomes the
            // picture to move
            stats = {
                ...stats,
                fallbackSteps: stats.fallbackSteps + 1,
                stepsReady: false,
            };
            const close = previewOf(view);
            if (close && exact) {
                drawPreview(view, close, started);
                return true;
            }
            const pyramid = pyramids.get(plan);
            const grid =
                pyramid &&
                pyramidFrame(
                    pyramid,
                    view,
                    plan,
                    store.scaleX,
                    store.scaleY,
                    pyramidBuffer,
                );
            if (grid) {
                pyramidBuffer = grid;
                putDensity(probe, plan, grid);
                keepExact(view);
                previewedSince = true;
                scheduleRefine();
                stats = {
                    ...stats,
                    paintMs: host.now() - started,
                    paints: stats.paints + 1,
                    previews: stats.previews + 1,
                    pyramidFrames: stats.pyramidFrames + 1,
                    previewing: true,
                    pending: false,
                };
                return true;
            }
            const transform = previewOf(view, true);
            if (transform && exact) {
                drawPreview(view, transform, started);
                return true;
            }
        }
        // the exact frame, a chunk at a time; the newest view replaces one under way
        cancelJob();
        if (resized) {
            canvas.width = store.width;
            canvas.height = store.height;
        }
        const frame = startProgressiveFrame(
            view,
            plan,
            store.scaleX,
            store.scaleY,
            buffers.grid,
        );
        if (!frame) return false;
        const pyramid = pyramids.get(plan);
        // the steps' indexes start preparing in idle time too
        steps.get(plan);
        // a new view or look (a reset, a key, a legend toggle, a theme) must not leave the old
        // picture up until the exact frame is complete: a step of it meanwhile (an exact one is
        // the frame itself), else its pyramid frame, or the points as they come
        let partial = resized;
        if (!partial && !settling) {
            const step = drawStep(
                view,
                plan,
                probe,
                store.scaleX,
                store.scaleY,
                started,
                false,
            );
            if (step?.kind === "exact") return true;
            const grid =
                !step &&
                pyramid &&
                pyramidFrame(
                    pyramid,
                    view,
                    plan,
                    store.scaleX,
                    store.scaleY,
                    pyramidBuffer,
                );
            if (grid) {
                pyramidBuffer = grid;
                putDensity(probe, plan, grid);
                stats = {
                    ...stats,
                    paints: stats.paints + 1,
                    previews: stats.previews + 1,
                    pyramidFrames: stats.pyramidFrames + 1,
                    previewing: true,
                };
            } else if (!step) {
                partial = true;
            }
        }
        job = { frame, view, partial, started };
        stats = { ...stats, pending: true };
        runJob();
        return true;
    };

    /** Draws the last exact frame scaled and moved, clipped to the plot. */
    const drawPreview = (
        view: ChartView,
        transform: PreviewTransform,
        started: number,
    ) => {
        if (!exact) return;
        const context = canvas.getContext("2d");
        if (!context) return;
        const store = backingStore(view.width, view.height, host.pixelRatio());
        const { plot } = view;
        context.setTransform(1, 0, 0, 1, 0, 0);
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.save();
        context.setTransform(store.scaleX, 0, 0, store.scaleY, 0, 0);
        context.beginPath();
        context.rect(plot.x, plot.y, plot.width, plot.height);
        context.clip();
        context.setTransform(
            transform.sx,
            0,
            0,
            transform.sy,
            transform.tx * store.scaleX,
            transform.ty * store.scaleY,
        );
        // nearest pixels: a smoothed resample blurs thin strokes below the ink they had
        context.imageSmoothingEnabled = false;
        context.drawImage(exact.surface as unknown as CanvasImageSource, 0, 0);
        context.restore();
        sampledOnScreen = false;
        previewedSince = true;
        scheduleRefine();
        stats = {
            ...stats,
            paintMs: host.now() - started,
            paints: stats.paints + 1,
            previews: stats.previews + 1,
            previewing: true,
            pending: job !== undefined,
        };
    };

    /**
     * The plan of a dense scatter (opaque squares of one size outnumbering the plot's pixels) in
     * token mode, whatever its volume: its gesture steps can be drawn from its points.
     */
    const denseScatter = (
        view: ChartView,
        current: ChartTokens,
        opacityOf: (seriesId: string) => number,
    ): ScatterPlan | undefined => {
        if (!data || paint !== paintMark || !levelOfDetail || !previews) {
            return undefined;
        }
        const probe = canvas.getContext("2d");
        if (!probe) return undefined;
        const store = backingStore(view.width, view.height, host.pixelRatio());
        return planScatter(
            view,
            data,
            current,
            (seriesId) => colorOf(probe, current, seriesId),
            opacityOf,
            store.scaleX,
            store.scaleY,
            0,
        );
    };

    /** Paints when anything drawn changed since the last paint. */
    const paintIfChanged = (
        exactOnly = false,
        /** the refine after a gesture: the view on screen is this one, previewed */
        settling = false,
    ) => {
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
        // a new picture: a blend under way stops (it never holds input back)
        cancelBlend();
        const onlyGeometry =
            !exactOnly &&
            painted.length > 0 &&
            sameKey(key.slice(1), painted.slice(1));
        painted = key;

        const started = host.now();
        const store = backingStore(view.width, view.height, pixelRatio);
        const selecting = selection.length > 0;
        const selected = new Set(selection.map((point) => point.seriesId));
        const opacityOf = (seriesId: string) =>
            selecting && !selected.has(seriesId)
                ? current.unselectedOpacity
                : 1;
        const gestureStep =
            onlyGeometry && (engine.is("zooming") || engine.is("panning"));
        if (paintBig(view, current, opacityOf, gestureStep, settling)) return;
        // a dense scatter below the progressive path (Epic F): its steps from its points too
        const dense = denseScatter(view, current, opacityOf);
        // no scatter to step through any more: its indexes are let go
        if (!dense) steps.destroy();
        if (
            gestureStep &&
            dense &&
            canvas.width === store.width &&
            canvas.height === store.height
        ) {
            const context = canvas.getContext("2d");
            if (
                context &&
                drawStep(
                    view,
                    dense,
                    context,
                    store.scaleX,
                    store.scaleY,
                    started,
                    true,
                )
            ) {
                return;
            }
        }
        const transform = onlyGeometry ? previewOf(view) : undefined;
        if (transform && exact && !enlargesPoints(view, transform)) {
            // the preview: the last exact frame, scaled and moved, clipped to the plot
            drawPreview(view, transform, started);
            return;
        }
        // the gesture rests on a sampled step: the exact frame blends in over it
        const blend =
            settling && sampledOnScreen && stats.previewing && holdForBlend();
        sampledOnScreen = false;

        if (canvas.width !== store.width) canvas.width = store.width;
        if (canvas.height !== store.height) canvas.height = store.height;
        const context = canvas.getContext("2d");
        context2d = context;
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
        // token mode: scatter points as pixels, under every other mark
        const rastered =
            paint === paintMark
                ? rasterScatter(
                      context,
                      view,
                      current,
                      store.scaleX,
                      store.scaleY,
                      opacityOf,
                      buffers,
                      levelOfDetail,
                  )
                : NOTHING;
        for (const series of view.series) {
            const seriesTokens = current.series[series.seriesId];
            if (!seriesTokens || rastered.series.has(series.seriesId)) continue;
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
        context.restore();
        keepExact(view);
        if (blend && exact) {
            const surface = exact.surface;
            startBlend(context, () => {
                context.drawImage(
                    surface as unknown as CanvasImageSource,
                    0,
                    0,
                );
            });
        }
        // the steps' indexes start preparing in idle time after an exact frame
        if (dense) steps.get(dense);
        stats = {
            ...stats,
            paintMs: host.now() - started,
            rasterPoints: rastered.points,
            densityCells: rastered.densityCells,
            paints: stats.paints + 1,
            previewing: false,
            pending: false,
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
        paintIfChanged(true);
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
    paintIfChanged(true);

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
                    paintIfChanged(true);
                    return { ok: true, value: null };
                case "refresh-tokens":
                    tokens = undefined;
                    force += 1;
                    paintIfChanged(true);
                    return { ok: true, value: null };
                case "repaint":
                    force += 1;
                    paintIfChanged(true);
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
            if (refineFrame !== undefined) host.cancelFrame(refineFrame);
            frame = undefined;
            refineFrame = undefined;
            cancelJob();
            cancelBlend();
            pyramids.destroy();
            steps.destroy();
        },
    };
}
