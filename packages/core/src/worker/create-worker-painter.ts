// The worker painter: the canvas renderer's scatter points painted off the main thread. The page
// hands its canvas to a worker (`transferControlToOffscreen`), posts each series' values once and
// then, per view change, one small frame message (the axes' lines and each series' look); the
// worker projects, rasters and puts the pixels (`serve-worker-painter.ts`). One frame is in flight
// at a time and a newer view replaces a waiting one, so a slow paint drops stale frames instead of
// queueing them. Hover, selection and focus stay DOM marks over it (decision 19). Where the page has
// no `OffscreenCanvas` or the app gives no worker, it falls back to the canvas painter on the main
// thread, with the same look.
import { type AxisLine, axisLine } from "../canvas/axis-line.ts";
import type { CanvasHost, OffPageCanvas } from "../canvas/canvas-host.ts";
import {
    createCanvasPainter,
    type PainterCanvas,
} from "../canvas/create-canvas-painter.ts";
import type { Rgba } from "../canvas/raster-points.ts";
import {
    type ChartTokens,
    readChartTokens,
} from "../canvas/read-chart-tokens.ts";
import type { CommandResult } from "../commands/command-types.ts";
import type { ChartData, StoredSeries } from "../data/create-chart-data.ts";
import type { ChartEngine } from "../engine/chart-engine.ts";
import { backingStore } from "../geometry/backing-store.ts";
import type { ChartModel } from "../model/create-chart-model.ts";
import { type WorkerPainterHost, workerHostOf } from "./worker-host.ts";
import type {
    ToWorker,
    WorkerFrame,
    WorkerLayer,
    WorkerPainted,
    WorkerPort,
} from "./worker-protocol.ts";

/** The canvas the worker painter takes over (an `HTMLCanvasElement`, or a stand-in in tests). */
export type WorkerCanvas = PainterCanvas & {
    transferControlToOffscreen?(): OffPageCanvas;
};

export interface WorkerPainterOptions {
    readonly engine: ChartEngine;
    readonly model: ChartModel;
    /** the chart's data store: each scatter series' values are posted from it once */
    readonly data: ChartData;
    readonly canvas: WorkerCanvas;
    /**
     * Starts the worker (the app's script calling `serveWorkerPainter(self)`); undefined: no
     * worker, the canvas painter paints on the main thread
     */
    readonly worker: () => WorkerPort | undefined;
    /** default: the canvas' window */
    readonly host?: WorkerPainterHost;
    /** aggregate dense opaque squares per device pixel (the same picture); default true */
    readonly levelOfDetail?: boolean;
}

/** What the last paints cost (a report for the perf harness, never a gate). */
export interface WorkerPaintStats {
    /** "worker", or "main-thread" when it fell back to the canvas painter */
    readonly mode: "worker" | "main-thread";
    /** the last paint's time in the worker (or on the main thread), ms */
    readonly paintMs: number;
    readonly paints: number;
    /** frames replaced by a newer one before the worker took them */
    readonly skipped: number;
    /** the main thread's time to build and post the last frame, ms */
    readonly postMs: number;
    /** series values posted, and the last post's time, ms */
    readonly uploads: number;
    readonly uploadMs: number;
    readonly densityCells: number;
    /** points the worker's last paint drew */
    readonly points: number;
    readonly tokenReads: number;
    /** why the worker stopped painting (its script failed, or a paint threw); unset while it paints */
    readonly error?: string;
}

export interface WorkerPainterGetMap {
    tokens: ChartTokens;
    "paint-stats": WorkerPaintStats;
}

export interface WorkerPainterActionMap {
    repaint: undefined;
    "refresh-tokens": undefined;
}

export type WorkerPainterAction = keyof WorkerPainterActionMap;

export interface WorkerPainter {
    get<K extends keyof WorkerPainterGetMap>(key: K): WorkerPainterGetMap[K];
    run(action: WorkerPainterAction): CommandResult<null>;
    /** stops listening and terminates the worker it started */
    destroy(): void;
}

const sameKey = (a: readonly unknown[], b: readonly unknown[]) =>
    a.length === b.length &&
    a.every((value, index) => Object.is(value, b[index]));

const unknownAction = (action: string): CommandResult<null> => ({
    ok: false,
    error: {
        code: "unknown_command",
        message: `No painter action "${action}"`,
    },
});

/** The canvas painter on the main thread, behind the worker painter's interface. */
function mainThreadPainter(
    options: WorkerPainterOptions,
    host: CanvasHost,
): WorkerPainter {
    const painter = createCanvasPainter({
        engine: options.engine,
        model: options.model,
        canvas: options.canvas,
        host,
        kind: "scatter",
        levelOfDetail: options.levelOfDetail,
    });
    return {
        get: ((key: keyof WorkerPainterGetMap) => {
            if (key === "tokens") return painter.get("tokens");
            if (key !== "paint-stats") return undefined;
            const stats = painter.get("paint-stats");
            return {
                mode: "main-thread",
                paintMs: stats.paintMs,
                paints: stats.paints,
                skipped: 0,
                postMs: 0,
                uploads: 0,
                uploadMs: 0,
                densityCells: stats.densityCells,
                points: stats.rasterPoints,
                tokenReads: stats.tokenReads,
            } satisfies WorkerPaintStats;
        }) as WorkerPainter["get"],
        run: (action) =>
            action === "repaint" || action === "refresh-tokens"
                ? painter.run(action)
                : unknownAction(action),
        destroy: painter.destroy,
    };
}

/** Creates the worker painter of one canvas: its scatter series, painted in a worker. */
export function createWorkerPainter(
    options: WorkerPainterOptions,
): WorkerPainter {
    const { engine, model, data, canvas } = options;
    const host = options.host ?? workerHostOf(canvas);
    const transfer = canvas.transferControlToOffscreen;
    const port = typeof transfer === "function" ? options.worker() : undefined;
    if (!port || typeof transfer !== "function") {
        return mainThreadPainter(options, host);
    }
    let offscreen: ReturnType<typeof transfer>;
    try {
        offscreen = transfer.call(canvas);
    } catch {
        // the canvas already has a context, or was transferred: stop the worker, paint here
        port.terminate?.();
        return mainThreadPainter(options, host);
    }
    const levelOfDetail = options.levelOfDetail ?? true;
    const post = (message: ToWorker, transferList?: Transferable[]) =>
        port.postMessage(message, transferList);
    post({ type: "canvas", canvas: offscreen }, [
        offscreen as unknown as Transferable,
    ]);

    const posted = new Map<string, StoredSeries>();
    let tokens: ChartTokens | undefined;
    let tokenIds = "";
    const colors = new Map<string, Rgba | null>();
    let painted: readonly unknown[] = [];
    let force = 0;
    let nextId = 0;
    let inFlight = false;
    let broken = false;
    let waiting: WorkerFrame | undefined;
    let stats: WorkerPaintStats = {
        mode: "worker",
        paintMs: 0,
        paints: 0,
        skipped: 0,
        postMs: 0,
        uploads: 0,
        uploadMs: 0,
        densityCells: 0,
        points: 0,
        tokenReads: 0,
    };

    const readTokens = (seriesIds: readonly string[]) => {
        tokens = readChartTokens(host.readStyle(canvas), seriesIds);
        tokenIds = seriesIds.join("\u0000");
        colors.clear();
        stats = { ...stats, tokenReads: stats.tokenReads + 1 };
        return tokens;
    };

    const colorOf = (current: ChartTokens, seriesId: string) => {
        let color = colors.get(seriesId);
        if (color === undefined) {
            color =
                host.parseColor(current.series[seriesId]?.color ?? "#000") ??
                null;
            colors.set(seriesId, color);
        }
        return color ?? undefined;
    };

    /** Posts a series' values when the worker does not have them yet (or has older ones). */
    const sendValues = (seriesId: string): boolean => {
        const stored = data.get(seriesId);
        if (!stored) return false;
        if (posted.get(seriesId) === stored) return true;
        const started = host.now();
        // copies: the page keeps its own values for hit-testing and the keyboard
        const x = stored.x.slice(0, stored.length);
        const y = stored.y.slice(0, stored.length);
        post({ type: "series", seriesId, x, y, length: stored.length }, [
            x.buffer,
            y.buffer,
        ]);
        posted.set(seriesId, stored);
        stats = {
            ...stats,
            uploads: stats.uploads + 1,
            uploadMs: host.now() - started,
        };
        return true;
    };

    const send = (frame: WorkerFrame) => {
        if (broken) return;
        if (inFlight) {
            if (waiting) stats = { ...stats, skipped: stats.skipped + 1 };
            waiting = frame;
            return;
        }
        inFlight = true;
        post({ type: "frame", frame });
    };

    const onMessage = (event: { readonly data?: unknown }) => {
        const message = event.data as WorkerPainted;
        if (message?.type !== "painted") return;
        if (message.error !== undefined) {
            stop(message.error);
            return;
        }
        stats = {
            ...stats,
            paintMs: message.paintMs,
            paints: stats.paints + 1,
            densityCells: message.densityCells,
            points: message.points,
        };
        inFlight = false;
        const next = waiting;
        waiting = undefined;
        if (next) send(next);
    };
    /** The worker cannot paint: no more frames are sent (the canvas is the worker's, so no fallback). */
    const stop = (error: string) => {
        broken = true;
        inFlight = false;
        waiting = undefined;
        stats = { ...stats, error };
    };
    const onError = (event: { readonly data?: unknown }) =>
        stop(
            (event as { message?: string }).message ||
                "the worker failed (its script, or a message it could not read)",
        );
    port.addEventListener("message", onMessage);
    port.addEventListener("error", onError);
    port.addEventListener("messageerror", onError);

    /** Builds and posts a frame when anything drawn changed since the last one. */
    const paintIfChanged = () => {
        const view = engine.get("view");
        const series = view.series.filter((entry) => entry.kind === "scatter");
        const ids = model.get("chart-state").series.map((entry) => entry.id);
        const current =
            tokens && tokenIds === ids.join("\u0000")
                ? tokens
                : readTokens(ids);
        const selection = model.get("selection");
        const selected = new Set(selection.map((point) => point.seriesId));
        const pixelRatio = host.pixelRatio();
        const key = [
            ...series.flatMap((entry) => [
                entry.seriesId,
                view.axisBy[entry.xAxisId],
                view.axisBy[entry.yAxisId],
                data.get(entry.seriesId),
            ]),
            view.plot,
            view.width,
            view.height,
            pixelRatio,
            current,
            [...selected].join("\u0000"),
            selection.length > 0,
            force,
        ];
        if (sameKey(key, painted)) return;
        painted = key;
        const started = host.now();
        const store = backingStore(view.width, view.height, pixelRatio);
        const layers: WorkerLayer[] = [];
        const visible = new Set<string>();
        for (const entry of series) {
            const own = current.series[entry.seriesId];
            const color = colorOf(current, entry.seriesId);
            const x = view.axisBy[entry.xAxisId];
            const y = view.axisBy[entry.yAxisId];
            const xLine: AxisLine | undefined = x && axisLine(x);
            const yLine: AxisLine | undefined = y && axisLine(y);
            if (!own || !color || !xLine || !yLine) continue;
            if (!sendValues(entry.seriesId)) continue;
            visible.add(entry.seriesId);
            layers.push({
                seriesId: entry.seriesId,
                x: xLine,
                y: yLine,
                color,
                opacity:
                    selection.length > 0 && !selected.has(entry.seriesId)
                        ? current.unselectedOpacity
                        : 1,
                size: own.pointSize,
                shape: own.pointShape,
            });
        }
        // values of series that left the chart are dropped in the worker
        for (const seriesId of [...posted.keys()]) {
            if (!data.get(seriesId)) {
                posted.delete(seriesId);
                post({ type: "drop", seriesId });
            }
        }
        nextId += 1;
        send({
            id: nextId,
            width: store.width,
            height: store.height,
            scaleX: store.scaleX,
            scaleY: store.scaleY,
            plot: view.plot,
            levelOfDetail,
            layers,
        });
        stats = { ...stats, postMs: host.now() - started };
    };

    const stopEngine = engine.subscribe((change) => {
        if (change === "view") paintIfChanged();
    });
    let frame: number | undefined;
    const schedule = () => {
        frame ??= host.requestFrame(() => {
            frame = undefined;
            paintIfChanged();
        });
    };
    const stopRatio = host.observePixelRatio(schedule);
    const stopTheme = host.observeTheme(() => {
        tokens = undefined;
        schedule();
    });
    paintIfChanged();

    return {
        get: ((key: keyof WorkerPainterGetMap) => {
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
        }) as WorkerPainter["get"],
        run: (action) => {
            switch (action) {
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
                    return unknownAction(action as string);
            }
        },
        destroy: () => {
            stopEngine();
            stopRatio();
            stopTheme();
            port.removeEventListener("message", onMessage);
            port.removeEventListener("error", onError);
            port.removeEventListener("messageerror", onError);
            port.terminate?.();
            if (frame !== undefined) host.cancelFrame(frame);
            frame = undefined;
        },
    };
}
