// The canvas painter of a layout's marks (a 5 000-node network, a 100 000-cell heatmap, a map's
// points), on the render pipeline (Epic G, #39): it draws mark buffers through the view's
// transform (`paintBuffers`: batched per look, a level of detail per shape kind), whatever the
// family. A layout on buffers hands them over; a layout of `Mark` objects (the families not moved
// yet, Epic H) is turned into buffers once per view. Framework-free, like the series painter: it
// subscribes to the engine and paints in the listener. The look comes from the app's `style`
// function (a fill, a stroke and its width, per mark), resolved once per buffers.
// - A viewport step of a buffer layout repaints from the buffers under the step's transform: every
//   mark when they fit the step's budget, else a stable sample; never a stretched picture. The
//   exact frame blends in at rest (at once under `prefers-reduced-motion`).
// - Past `progressiveMarks` an exact frame is painted a chunk at a time off the page and shown
//   complete; the last frame stays until then.
// - The hovered, focused and selected marks go on an optional overlay canvas: a hover repaints
//   only the overlay, never the marks (`Chart.Marks hovered` does the same in SVG).
import {
    identityTransform,
    sameTransform,
    type ViewTransform,
} from "../coord/view-transform.ts";
import type { ChartEngine } from "../engine/chart-engine.ts";
import { isBufferView } from "../marks/create-buffer-view.ts";
import type { LayoutView } from "../marks/create-layout-view.ts";
import { marksToBuffers } from "../marks/create-mark-buffers-builder.ts";
import type { Mark } from "../marks/mark.ts";
import type { MarkBuffers } from "../marks/mark-buffers.ts";
import type { ChartModel } from "../model/create-chart-model.ts";
import { backingStore } from "./backing-store.ts";
import {
    type CanvasDrawingContext,
    type CanvasHost,
    canvasHostOf,
    type OffPageCanvas,
} from "./canvas-host.ts";
import type { PainterCanvas } from "./create-canvas-painter.ts";
import {
    type BufferLooks,
    paintBuffers,
    resolveLooks,
} from "./paint-buffers.ts";
import { CHUNK_BUDGET_MS } from "./progressive-scatter.ts";
import { traceMark } from "./trace-mark.ts";

/** A mark's look; absent fill or stroke: not filled or not stroked. */
export interface MarkStyle {
    readonly fill?: string;
    readonly stroke?: string;
    readonly lineWidth?: number;
    readonly opacity?: number;
}

/** Why a mark is on the overlay. */
export type OverlayReason = "hovered" | "focused" | "selected";

export interface MarksPainterOptions {
    readonly engine: ChartEngine;
    readonly canvas: PainterCanvas;
    /**
     * a mark's look, or null to skip it; keep the returned objects few (they key the batches).
     * Called once per mark when the buffers or the style change (Epic G), with one cursor moved
     * from mark to mark: read its fields (series, index, part, value, depth, tone, fields), never
     * keep it or compare it by identity; its places are the layout's own units, not pixels.
     */
    readonly style: (mark: Mark) => MarkStyle | null;
    readonly host?: CanvasHost;
    /**
     * a canvas over the marks for the hovered, focused and selected marks: a hover repaints it
     * alone (optional: the SVG overlay of `Chart.Marks` does the same in the DOM)
     */
    readonly overlay?: PainterCanvas;
    /** the overlay's look of a mark and why it is there (default: `style`) */
    readonly overlayStyle?: (
        mark: Mark,
        reason: OverlayReason,
    ) => MarkStyle | null;
    /** the model, for the selected marks on the overlay */
    readonly model?: ChartModel;
    /** an exact frame past this many marks is painted a chunk at a time (default 50 000) */
    readonly progressiveMarks?: number;
    /** the marks a gesture step draws at most before it samples (default: measured) */
    readonly stepMarks?: number;
}

export interface MarksPaintStats {
    readonly paints: number;
    /** the marks of the last frame */
    readonly marks: number;
    /** paths drawn: one per run of marks of the same look */
    readonly batches: number;
    readonly paintMs: number;
    /** gesture steps that drew every mark, and those that drew a sample (Epic G) */
    readonly exactSteps: number;
    readonly sampledSteps: number;
    /** marks the last step drew, and over every step */
    readonly stepMarks: number;
    readonly stepMarksTotal: number;
    /** the last step's sample level (0: every mark) and its budget */
    readonly stepLevel: number;
    readonly stepBudget: number;
    /** exact frames painted a chunk at a time, and their chunks */
    readonly progressiveFrames: number;
    readonly chunks: number;
    /** exact frames blended in over a sampled step */
    readonly blends: number;
    /** overlay paints (a hover, a focus, a selection) */
    readonly overlayPaints: number;
    /** an exact frame still under way (chunks left, a blend running) */
    readonly pending: boolean;
}

export interface MarksPainter {
    /** paints now (a new style function's looks) */
    repaint(): void;
    setStyle(style: MarksPainterOptions["style"]): void;
    stats(): MarksPaintStats;
    destroy(): void;
}

/** marks per path at most: a path of tens of thousands of subpaths fills far slower than many */
const PATH_CHUNK = 256;

/**
 * Paints marks on a context in CSS pixels; consecutive marks of the same look share a path, in
 * chunks. A polygon (rings with holes) is filled alone, even-odd; the other shapes share a path
 * filled non-zero, so overlapping marks of one look never cancel out. The direct paint of `Mark`
 * objects (the overlay's few marks, and the reference the buffer painter is checked against).
 */
export function paintMarks(
    context: CanvasRenderingContext2D,
    marks: readonly Mark[],
    style: (mark: Mark) => MarkStyle | null,
): number {
    let batches = 0;
    let current: MarkStyle | null = null;
    let open = false;
    let traced = 0;
    let rule: CanvasFillRule = "nonzero";
    const flush = () => {
        if (!open || !current) return;
        context.globalAlpha = current.opacity ?? 1;
        if (current.fill) {
            context.fillStyle = current.fill;
            context.fill(rule);
        }
        if (current.stroke) {
            context.strokeStyle = current.stroke;
            context.lineWidth = current.lineWidth ?? 1;
            context.stroke();
        }
        batches += 1;
        open = false;
        traced = 0;
    };
    for (const mark of marks) {
        const look = style(mark);
        if (!look) continue;
        const polygon = mark.shape.type === "polygon";
        if (
            look !== current ||
            polygon ||
            rule === "evenodd" ||
            traced >= PATH_CHUNK
        ) {
            flush();
            current = look;
        }
        if (!open) {
            context.beginPath();
            open = true;
            rule = polygon ? "evenodd" : "nonzero";
        }
        traceMark(context, mark.shape);
        traced += 1;
    }
    flush();
    context.globalAlpha = 1;
    return batches;
}

/** an exact frame of more marks than this is painted a chunk at a time */
const PROGRESSIVE_MARKS = 50_000;
/** a step's budget before any is measured, and its floor */
const FIRST_STEP_MARKS = 20_000;
const MIN_STEP_MARKS = 2_000;
/** a step's share of a frame: half the chunk budget, as the scatter's steps (decision 73) */
const STEP_BUDGET_MS = CHUNK_BUDGET_MS / 2;
const BLEND_MS = 150;

/** The marks a layout view draws: its buffers and transform, or its marks as buffers. */
interface Source {
    readonly buffers: MarkBuffers;
    readonly transform: ViewTransform;
}

const bridged = new WeakMap<LayoutView, MarkBuffers>();

/** A layout view's buffers: its own, or its marks turned into buffers once (Epic H moves them). */
export function buffersOfView(view: LayoutView): Source {
    if (isBufferView(view)) {
        return { buffers: view.buffers, transform: view.transform };
    }
    let buffers = bridged.get(view);
    if (!buffers) {
        buffers = marksToBuffers(view.marks);
        bridged.set(view, buffers);
    }
    return { buffers, transform: identityTransform() };
}

type Store = ReturnType<typeof backingStore>;

export function createMarksPainter(options: MarksPainterOptions): MarksPainter {
    const { engine, canvas } = options;
    const host = options.host ?? canvasHostOf(canvas);
    const progressiveMarks = options.progressiveMarks ?? PROGRESSIVE_MARKS;
    let style = options.style;
    let looks:
        | { buffers: MarkBuffers; style: unknown; looks: BufferLooks }
        | undefined;
    /** what the canvas shows: its buffers, transform, size, and whether it is exact */
    let shown:
        | {
              buffers: MarkBuffers;
              transform: ViewTransform;
              size: string;
              exact: boolean;
          }
        | undefined;
    let lastLayout: LayoutView | undefined;
    let lastSize = "";
    let measuredRate = 0;
    let stats: MarksPaintStats = {
        paints: 0,
        marks: 0,
        batches: 0,
        paintMs: 0,
        exactSteps: 0,
        sampledSteps: 0,
        stepMarks: 0,
        stepMarksTotal: 0,
        stepLevel: 0,
        stepBudget: 0,
        progressiveFrames: 0,
        chunks: 0,
        blends: 0,
        overlayPaints: 0,
        pending: false,
    };
    /** an exact frame under way off the page (progressive chunks, or a blend) */
    let pending: (() => void) | undefined;
    let offPage: OffPageCanvas | undefined;

    const looksOf = (buffers: MarkBuffers) => {
        if (!looks || looks.buffers !== buffers || looks.style !== style) {
            looks = { buffers, style, looks: resolveLooks(buffers, style) };
        }
        return looks.looks;
    };

    const stopPending = () => {
        pending?.();
        pending = undefined;
    };

    const later = (callback: () => void) => {
        const id = host.requestFrame(callback);
        pending = () => host.cancelFrame(id);
    };

    const prepare = (context: CanvasDrawingContext, store: Store) => {
        context.setTransform(1, 0, 0, 1, 0, 0);
        context.clearRect(0, 0, store.width, store.height);
        context.setTransform(store.scaleX, 0, 0, store.scaleY, 0, 0);
        context.lineJoin = "round";
        context.lineCap = "round";
    };

    /** paints marks `[from, to)` (or a sample) of a source on a context */
    const draw = (
        context: CanvasDrawingContext,
        source: Source,
        range: { from?: number; to?: number; level?: number },
    ) => {
        const { width, height } = engine.get("view");
        return paintBuffers(
            context as CanvasRenderingContext2D,
            source.buffers,
            looksOf(source.buffers),
            {
                transform: source.transform,
                pixelRatio: host.pixelRatio(),
                // what the canvas cannot show (a family may draw past its plot)
                clip: {
                    left: -1,
                    top: -1,
                    right: width + 1,
                    bottom: height + 1,
                },
                ...range,
            },
        );
    };

    const offPageCanvas = (width: number, height: number) => {
        if (!host.createCanvas) return undefined;
        offPage ??= host.createCanvas(width, height);
        if (offPage.width !== width) offPage.width = width;
        if (offPage.height !== height) offPage.height = height;
        return offPage;
    };

    /** puts an off-page picture of the canvas' own size on it, at one to one, at an opacity */
    const put = (
        context: CanvasRenderingContext2D,
        picture: OffPageCanvas,
        alpha: number,
        clear: boolean,
    ) => {
        context.setTransform(1, 0, 0, 1, 0, 0);
        if (clear) context.clearRect(0, 0, canvas.width, canvas.height);
        context.globalAlpha = alpha;
        context.drawImage(picture as unknown as CanvasImageSource, 0, 0);
        context.globalAlpha = 1;
    };

    /** The exact frame of a source: at once, a chunk at a time, or blended in over a step. */
    const paintExact = (
        context: CanvasRenderingContext2D,
        source: Source,
        store: Store,
        size: string,
        blend: boolean,
    ) => {
        stopPending();
        const started = host.now();
        const total = source.buffers.count;
        const progressive = total > progressiveMarks;
        const wanted = progressive || (blend && !host.reducedMotion?.());
        const surface = wanted
            ? offPageCanvas(store.width, store.height)
            : undefined;
        const surfaceContext = surface?.getContext("2d") ?? undefined;
        if (!surface || !surfaceContext) {
            prepare(context, store);
            const result = draw(context, source, {});
            shown = { ...source, size, exact: true };
            stats = {
                ...stats,
                paints: stats.paints + 1,
                marks: result.marks,
                batches: result.batches,
                paintMs: host.now() - started,
            };
            return;
        }
        prepare(surfaceContext, store);
        let next = 0;
        let batches = 0;
        let marks = 0;
        let chunks = 0;
        const chunkSize = progressive
            ? Math.max(1, Math.floor(progressiveMarks / 4))
            : total;
        const show = () => {
            if (!blend || host.reducedMotion?.()) {
                put(context, surface, 1, true);
                return;
            }
            // the step stays drawn and the exact frame fades in over it
            const from = host.now();
            stats = { ...stats, blends: stats.blends + 1 };
            // each frame draws over the last one: the alpha that brings the coverage up to `t`
            let reached = 0;
            const fade = () => {
                pending = undefined;
                const t = Math.min(1, (host.now() - from) / BLEND_MS);
                const alpha = t >= 1 ? 1 : (t - reached) / (1 - reached);
                reached = t;
                put(context, surface, alpha, t >= 1);
                if (t < 1) later(fade);
            };
            later(fade);
        };
        const chunk = () => {
            pending = undefined;
            const until = host.now() + CHUNK_BUDGET_MS;
            do {
                const to = Math.min(total, next + chunkSize);
                const result = draw(surfaceContext, source, { from: next, to });
                batches += result.batches;
                marks += result.marks;
                chunks += 1;
                next = to;
            } while (next < total && host.now() < until);
            if (next < total) {
                later(chunk);
                return;
            }
            shown = { ...source, size, exact: true };
            stats = {
                ...stats,
                paints: stats.paints + 1,
                marks,
                batches,
                paintMs: host.now() - started,
                progressiveFrames:
                    stats.progressiveFrames + (progressive ? 1 : 0),
                chunks: stats.chunks + (progressive ? chunks : 0),
            };
            show();
        };
        chunk();
    };

    /** A gesture step: every mark under the step's transform when they fit, else a sample. */
    const paintStep = (
        context: CanvasRenderingContext2D,
        source: Source,
        store: Store,
        size: string,
    ) => {
        stopPending();
        const started = host.now();
        const budget =
            options.stepMarks ??
            Math.max(
                MIN_STEP_MARKS,
                measuredRate > 0
                    ? Math.floor(measuredRate * STEP_BUDGET_MS)
                    : FIRST_STEP_MARKS,
            );
        const total = source.buffers.count;
        let level = 0;
        while (total / 2 ** level > budget) level += 1;
        prepare(context, store);
        const result = draw(context, source, { level });
        const spent = host.now() - started;
        if (result.marks >= budget / 2 && spent > 0) {
            const rate = result.marks / spent;
            measuredRate = measuredRate > 0 ? (measuredRate + rate) / 2 : rate;
        }
        shown = { ...source, size, exact: level === 0 };
        stats = {
            ...stats,
            paints: stats.paints + 1,
            marks: result.marks,
            batches: result.batches,
            paintMs: spent,
            exactSteps: stats.exactSteps + (level === 0 ? 1 : 0),
            sampledSteps: stats.sampledSteps + (level > 0 ? 1 : 0),
            stepMarks: result.marks,
            stepMarksTotal: stats.stepMarksTotal + result.marks,
            stepLevel: level,
            stepBudget: budget,
        };
    };

    const gesturing = () => engine.is("zooming") || engine.is("panning");

    const paint = (force: boolean) => {
        const view = engine.get("view");
        const layout = view.layout;
        const store = backingStore(view.width, view.height, host.pixelRatio());
        const size = `${store.width}x${store.height}`;
        // a sampled step left on the canvas at rest, its exact frame not under way yet
        const atRest =
            !gesturing() &&
            shown !== undefined &&
            !shown.exact &&
            pending === undefined;
        if (!force && !atRest && layout === lastLayout && size === lastSize) {
            return;
        }
        lastLayout = layout;
        if (size !== lastSize) {
            canvas.width = store.width;
            canvas.height = store.height;
            lastSize = size;
        }
        const context = canvas.getContext("2d");
        if (!context) return;
        if (!layout) {
            stopPending();
            context.setTransform(1, 0, 0, 1, 0, 0);
            context.clearRect(0, 0, store.width, store.height);
            shown = undefined;
            return;
        }
        if (!isBufferView(layout)) {
            // a family not on buffers yet (Epic H) lays out again at every step: its marks are
            // painted as they are, as before the pipeline (turning them into buffers per step
            // would cost more than the paint)
            stopPending();
            const started = host.now();
            prepare(context, store);
            const batches = paintMarks(context, layout.marks, style);
            shown = undefined;
            stats = {
                ...stats,
                paints: stats.paints + 1,
                marks: layout.marks.length,
                batches,
                paintMs: host.now() - started,
            };
            return;
        }
        const source = buffersOfView(layout);
        const sameBuffers =
            shown !== undefined &&
            shown.buffers === source.buffers &&
            shown.size === size;
        if (
            !force &&
            sameBuffers &&
            shown?.exact &&
            sameTransform(shown.transform, source.transform)
        ) {
            return;
        }
        // a viewport step of the same buffers (a family not on buffers yet re-lays out instead)
        if (!force && sameBuffers && gesturing()) {
            paintStep(context, source, store, size);
            return;
        }
        paintExact(context, source, store, size, sameBuffers && atRest);
    };

    // ---- the overlay: the hovered, focused and selected marks, painted alone ----
    const overlay = options.overlay;
    const paintOverlay = () => {
        if (!overlay) return;
        const view = engine.get("view");
        const layout = view.layout;
        const store = backingStore(view.width, view.height, host.pixelRatio());
        if (overlay.width !== store.width) overlay.width = store.width;
        if (overlay.height !== store.height) overlay.height = store.height;
        const context = overlay.getContext("2d");
        if (!context) return;
        prepare(context, store);
        stats = { ...stats, overlayPaints: stats.overlayPaints + 1 };
        if (!layout) return;
        const look = options.overlayStyle ?? ((mark: Mark) => style(mark));
        const entries: { mark: Mark; reason: OverlayReason }[] = [];
        for (const point of options.model?.get("chart-state").selection ?? []) {
            const mark = layout.markOf(point);
            if (mark) entries.push({ mark, reason: "selected" });
        }
        const focused = engine.get("focused-point");
        const focusedMark = focused ? layout.markOf(focused) : undefined;
        if (focusedMark) entries.push({ mark: focusedMark, reason: "focused" });
        const target = engine.get("hover")?.target;
        const hovered = target ? layout.markOf(target) : undefined;
        if (hovered) entries.push({ mark: hovered, reason: "hovered" });
        for (const { mark, reason } of entries) {
            paintMarks(context as CanvasRenderingContext2D, [mark], (m) =>
                look(m, reason),
            );
        }
    };

    const stopEngine = engine.subscribe((change) => {
        if (change === "view") {
            paint(false);
            paintOverlay();
        } else if (change === "gesture") {
            // a gesture that rested on a sampled step: its exact frame, blended in
            paint(false);
        } else if (change === "hover" || change === "focus") {
            paintOverlay();
        }
    });
    let frame: number | undefined;
    const schedule = () => {
        frame ??= host.requestFrame(() => {
            frame = undefined;
            paint(true);
            paintOverlay();
        });
    };
    const stopRatio = host.observePixelRatio(schedule);
    paint(true);
    paintOverlay();

    return {
        repaint: () => {
            // the app's style read again (an adapter's stable wrapper over a new function)
            looks = undefined;
            paint(true);
            paintOverlay();
        },
        setStyle(next) {
            style = next;
            paint(true);
            paintOverlay();
        },
        stats: () => ({ ...stats, pending: pending !== undefined }),
        destroy() {
            stopEngine();
            stopRatio();
            stopPending();
            if (frame !== undefined) host.cancelFrame(frame);
            offPage = undefined;
            const context = overlay?.getContext("2d");
            if (overlay && context) {
                context.setTransform(1, 0, 0, 1, 0, 0);
                context.clearRect(0, 0, overlay.width, overlay.height);
            }
        },
    };
}
