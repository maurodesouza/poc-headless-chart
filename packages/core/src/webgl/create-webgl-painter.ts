// The WebGL renderer: a third renderer of the engine's view (AGENTS.md rule 1), for volumes no 2D
// canvas paints in a frame. Each series' values are uploaded once (`encodeValues`) and a frame is
// only uniforms: the axes' lines from the view (domain start, scale, offset), so a zoom or a pan
// costs the CPU next to nothing and never reads the view's projected points or downsampled lines
// (the view computes them lazily). Scatter points are point sprites (squares, or discs); lines are
// one quad per segment, as wide as the line token. Colours, sizes, widths and the selection's fade
// come from the same CSS custom properties as the canvas (token mode), read on a theme change
// only. Hover, selection and focus stay DOM marks over it (decision 19), so accessibility never
// depends on the renderer. The context comes through the host, and a lost context is restored and
// repainted.

import { type AxisLine, axisLine } from "../canvas/axis-line.ts";
import type { Rgba } from "../canvas/raster-points.ts";
import {
    type ChartTokens,
    readChartTokens,
} from "../canvas/read-chart-tokens.ts";
import type { CommandResult } from "../commands/command-types.ts";
import type { ChartData } from "../data/create-chart-data.ts";
import type { ChartEngine } from "../engine/chart-engine.ts";
import type { ChartView, SeriesView } from "../engine/engine-types.ts";
import { backingStore } from "../geometry/backing-store.ts";
import type { MarkBuffers } from "../marks/mark-buffers.ts";
import type { SeriesKind } from "../model/chart-types.ts";
import type { ChartModel } from "../model/create-chart-model.ts";
import { type WebglCanvas, type WebglHost, webglHostOf } from "./webgl-host.ts";
import {
    createProgram,
    encodeValues,
    LINE_FRAGMENT,
    LINE_VERTEX,
    POINT_FRAGMENT,
    POINT_VERTEX,
    type Program,
    splitValue,
} from "./webgl-programs.ts";

export interface WebglPainterOptions {
    readonly engine: ChartEngine;
    readonly model: ChartModel;
    /**
     * the chart's data store; the values uploaded are each series' mark buffers, the store's own
     * arrays (Epic G), once per stored series
     */
    readonly data: ChartData;
    readonly canvas: WebglCanvas;
    /** default: the canvas' window */
    readonly host?: WebglHost;
    /** only the series of these kinds; default scatter and line (the others: SVG or canvas) */
    readonly kind?: SeriesKind | readonly SeriesKind[];
}

/** What the last paints cost (a report for the perf harness, never a gate). */
export interface WebglPaintStats {
    /** the last paint's CPU time (uniforms and draw calls), ms */
    readonly paintMs: number;
    readonly paints: number;
    /** series values uploaded so far, and the last upload step's time */
    readonly uploads: number;
    readonly uploadMs: number;
    /** points the last paint drew (fewer than the data while a big series is still uploading) */
    readonly points: number;
    /** a big series is still uploading: the frames that follow draw more of it (Epic E) */
    readonly pending: boolean;
    readonly tokenMs: number;
    readonly tokenReads: number;
    readonly contextLosses: number;
    /** false when the page has no WebGL2: nothing is drawn */
    readonly supported: boolean;
}

export interface WebglPainterGetMap {
    tokens: ChartTokens;
    "paint-stats": WebglPaintStats;
}

export interface WebglPainterActionMap {
    repaint: undefined;
    "refresh-tokens": undefined;
}

export type WebglPainterAction = keyof WebglPainterActionMap;

export interface WebglPainter {
    get<K extends keyof WebglPainterGetMap>(key: K): WebglPainterGetMap[K];
    run(action: WebglPainterAction): CommandResult<null>;
    /** stops listening and frees the GPU buffers */
    destroy(): void;
}

/** A series' points: its buffers' columns (the data store's arrays, Epic G). */
interface PointColumns {
    readonly x: Float64Array;
    readonly y: Float64Array;
    readonly length: number;
}

/** The columns of a scatter's circles or a line's vertices, or undefined (bars, nothing). */
function columnsOf(series: SeriesView): PointColumns | undefined {
    const run = series.buffers.runs[0];
    if (run?.kind === "circle" && run.cx instanceof Float64Array) {
        const y = run.cy;
        return y instanceof Float64Array
            ? { x: run.cx, y, length: run.length }
            : undefined;
    }
    if (
        run?.kind === "polyline" &&
        run.xs instanceof Float64Array &&
        run.ys instanceof Float64Array
    ) {
        return { x: run.xs, y: run.ys, length: run.xs.length };
    }
    return undefined;
}

/** One series' values on the GPU. */
interface Upload {
    /** what was uploaded: the series' buffers (one per stored series: a new `data.set`, new
     * buffers, even over the same arrays) and their columns */
    readonly source: MarkBuffers;
    readonly stored: PointColumns;
    readonly buffer: WebGLBuffer;
    readonly length: number;
    readonly originX: number;
    readonly originY: number;
    /** the points on the GPU so far: a big series arrives in chunks, a frame at a time */
    uploaded: number;
}

const FLOAT = 4;
const STRIDE = 4 * FLOAT;
/**
 * A big series is uploaded this many points at a time (4 MB): the first frame draws the first
 * chunk of every series and the next frames add chunks within `UPLOAD_BUDGET_MS`, so a 10 M point
 * upload never blocks a frame. The points of a series are in no spatial order, so a first chunk
 * is a thinned picture of the whole cloud (Epic E, decision 59).
 */
const UPLOAD_CHUNK = 1 << 18;
const UPLOAD_BUDGET_MS = 8;

function originOf(values: Float64Array, length: number): number {
    for (let i = 0; i < length; i++) {
        const value = values[i] as number;
        if (Number.isFinite(value)) return value;
    }
    return 0;
}

const sameKey = (a: readonly unknown[], b: readonly unknown[]) =>
    a.length === b.length &&
    a.every((value, index) => Object.is(value, b[index]));

/** Creates the WebGL painter of one canvas, over a chart's engine and data. */
export function createWebglPainter(options: WebglPainterOptions): WebglPainter {
    const { engine, model, canvas } = options;
    const host = options.host ?? webglHostOf(canvas);
    const kinds: readonly SeriesKind[] =
        options.kind === undefined
            ? ["scatter", "line"]
            : typeof options.kind === "string"
              ? [options.kind]
              : options.kind;
    let gl: WebGL2RenderingContext | null = null;
    let programs: { points: Program; lines: Program } | undefined;
    let vao: WebGLVertexArrayObject | null = null;
    const uploads = new Map<string, Upload>();
    /** the series the last paint drew: only their chunks are worth uploading (and waiting for) */
    let drawnIds = new Set<string>();
    /** the drawn series' uploads still arriving */
    const arriving = (): Upload[] => {
        const sources = new Map(
            engine
                .get("view")
                .series.map((series) => [series.seriesId, series.buffers]),
        );
        return [...uploads.entries()]
            .filter(
                ([seriesId, upload]) =>
                    drawnIds.has(seriesId) &&
                    sources.get(seriesId) === upload.source &&
                    upload.uploaded < upload.length,
            )
            .map(([, upload]) => upload);
    };
    let tokens: ChartTokens | undefined;
    let tokenIds = "";
    const colors = new Map<string, Rgba | null>();
    let painted: readonly unknown[] = [];
    let force = 0;
    let lost = false;
    let stats: WebglPaintStats = {
        paintMs: 0,
        paints: 0,
        uploads: 0,
        uploadMs: 0,
        tokenMs: 0,
        tokenReads: 0,
        contextLosses: 0,
        supported: true,
        points: 0,
        pending: false,
    };
    /** the reused staging buffer of one chunk */
    let staging: Float32Array | undefined;

    const setUp = (): boolean => {
        // no WebGL2, or programs the driver cannot build: not tried again on every view
        if (lost || !stats.supported) return false;
        if (gl && programs) return true;
        gl = host.context(canvas);
        if (!gl) {
            stats = { ...stats, supported: false };
            return false;
        }
        try {
            programs = {
                points: createProgram(gl, POINT_VERTEX, POINT_FRAGMENT),
                lines: createProgram(gl, LINE_VERTEX, LINE_FRAGMENT),
            };
        } catch {
            // a driver that cannot build the programs draws nothing, as one without WebGL2
            gl = null;
            stats = { ...stats, supported: false };
            return false;
        }
        vao = gl.createVertexArray();
        uploads.clear();
        return true;
    };

    const readTokens = (seriesIds: readonly string[]) => {
        const started = host.now();
        tokens = readChartTokens(host.readStyle(canvas), seriesIds);
        tokenIds = seriesIds.join("\u0000");
        colors.clear();
        stats = {
            ...stats,
            tokenMs: host.now() - started,
            tokenReads: stats.tokenReads + 1,
        };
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

    /** Uploads the next chunk of a big series. */
    const uploadChunk = (context: WebGL2RenderingContext, upload: Upload) => {
        const from = upload.uploaded;
        const count = Math.min(UPLOAD_CHUNK, upload.length - from);
        if (count <= 0) return;
        staging ??= new Float32Array(UPLOAD_CHUNK * 4);
        const { stored } = upload;
        const chunk = encodeValues(
            stored.x.subarray(from, from + count),
            stored.y.subarray(from, from + count),
            count,
            upload.originX,
            upload.originY,
            staging,
        );
        context.bindBuffer(context.ARRAY_BUFFER, upload.buffer);
        context.bufferSubData(
            context.ARRAY_BUFFER,
            from * STRIDE,
            chunk,
            0,
            count * 4,
        );
        upload.uploaded = from + count;
    };

    /**
     * The series' values on the GPU, uploaded on first use and when its data is replaced; a big
     * series only its first chunk (the rest follows on the next frames: `continueUploads`).
     */
    const uploadOf = (
        context: WebGL2RenderingContext,
        series: SeriesView,
    ): Upload | undefined => {
        const { seriesId } = series;
        const stored = columnsOf(series);
        if (!stored) return undefined;
        const known = uploads.get(seriesId);
        if (known?.source === series.buffers) {
            // drawn again after a pause (hidden meanwhile): the rest of it follows
            if (known.uploaded < known.length) scheduleUploads();
            return known;
        }
        const started = host.now();
        if (known) context.deleteBuffer(known.buffer);
        const buffer = context.createBuffer();
        if (!buffer) return undefined;
        const originX = originOf(stored.x, stored.length);
        const originY = originOf(stored.y, stored.length);
        context.bindBuffer(context.ARRAY_BUFFER, buffer);
        const upload: Upload = {
            source: series.buffers,
            stored,
            buffer,
            length: stored.length,
            originX,
            originY,
            uploaded: 0,
        };
        if (stored.length <= UPLOAD_CHUNK) {
            context.bufferData(
                context.ARRAY_BUFFER,
                encodeValues(
                    stored.x,
                    stored.y,
                    stored.length,
                    originX,
                    originY,
                ),
                context.STATIC_DRAW,
            );
            upload.uploaded = stored.length;
        } else {
            // the whole buffer now, its values a chunk at a time
            context.bufferData(
                context.ARRAY_BUFFER,
                stored.length * STRIDE,
                context.STATIC_DRAW,
            );
            uploadChunk(context, upload);
            scheduleUploads();
        }
        uploads.set(seriesId, upload);
        stats = {
            ...stats,
            uploads: stats.uploads + 1,
            uploadMs: host.now() - started,
        };
        return upload;
    };

    /** Uploads chunks of the big series, a series after another, within a frame's budget. */
    let uploadFrame: number | undefined;
    const continueUploads = () => {
        uploadFrame = undefined;
        const context = gl;
        if (!context || lost) return;
        const started = host.now();
        let left = arriving();
        while (left.length > 0) {
            for (const upload of left) uploadChunk(context, upload);
            left = left.filter((upload) => upload.uploaded < upload.length);
            if (host.now() - started >= UPLOAD_BUDGET_MS) break;
        }
        stats = { ...stats, uploadMs: host.now() - started };
        force += 1;
        paintIfChanged();
        if (left.length > 0) scheduleUploads();
    };
    const scheduleUploads = () => {
        uploadFrame ??= host.requestFrame(continueUploads);
    };

    /** Sets the projection uniforms of one series (its axes' lines, less its origin). */
    const project = (
        context: WebGL2RenderingContext,
        program: Program,
        upload: Upload,
        x: AxisLine,
        y: AxisLine,
        view: ChartView,
    ) => {
        const [startXHi, startXLo] = splitValue(x.d0 - upload.originX);
        const [startYHi, startYLo] = splitValue(y.d0 - upload.originY);
        context.uniform2f(program.uniform("u_startHi"), startXHi, startYHi);
        context.uniform2f(program.uniform("u_startLo"), startXLo, startYLo);
        context.uniform2f(program.uniform("u_scale"), x.a, y.a);
        context.uniform2f(program.uniform("u_offset"), x.p0, y.p0);
        context.uniform2f(
            program.uniform("u_viewport"),
            view.width,
            view.height,
        );
    };

    const bindValues = (
        context: WebGL2RenderingContext,
        program: Program,
        upload: Upload,
        names: readonly [string, string],
        shift: number,
        divisor: number,
    ) => {
        context.bindBuffer(context.ARRAY_BUFFER, upload.buffer);
        const [hi, lo] = names;
        for (const [name, offset] of [
            [hi, 0],
            [lo, 2 * FLOAT],
        ] as const) {
            const location = program.attribute(name);
            if (location < 0) continue;
            context.enableVertexAttribArray(location);
            context.vertexAttribPointer(
                location,
                2,
                context.FLOAT,
                false,
                STRIDE,
                offset + shift * STRIDE,
            );
            context.vertexAttribDivisor(location, divisor);
        }
    };

    const draw = (
        context: WebGL2RenderingContext,
        view: ChartView,
        current: ChartTokens,
        opacityOf: (seriesId: string) => number,
    ): number => {
        let drawn = 0;
        if (!programs) return drawn;
        for (const series of view.series) {
            const own = current.series[series.seriesId];
            const color = colorOf(current, series.seriesId);
            const x = view.axisBy[series.xAxisId];
            const y = view.axisBy[series.yAxisId];
            const xLine = x && axisLine(x);
            const yLine = y && axisLine(y);
            if (!own || !color || !xLine || !yLine) continue;
            const upload = uploadOf(context, series);
            if (!upload || upload.uploaded === 0) continue;
            const count = upload.uploaded;
            const alpha = color[3] * opacityOf(series.seriesId);
            const ratio = host.pixelRatio();
            if (series.kind === "scatter") {
                const program = programs.points;
                context.useProgram(program.program);
                project(context, program, upload, xLine, yLine, view);
                const size = Math.max(1, Math.round(own.pointSize * ratio));
                context.uniform1f(program.uniform("u_size"), size);
                context.uniform1f(
                    program.uniform("u_round"),
                    own.pointShape === "circle" ? 1 : 0,
                );
                context.uniform4f(
                    program.uniform("u_color"),
                    color[0] / 255,
                    color[1] / 255,
                    color[2] / 255,
                    alpha,
                );
                bindValues(context, program, upload, ["a_hi", "a_lo"], 0, 0);
                context.drawArrays(context.POINTS, 0, count);
                drawn += count;
                continue;
            }
            if (count < 2) continue;
            const program = programs.lines;
            context.useProgram(program.program);
            project(context, program, upload, xLine, yLine, view);
            context.uniform1f(
                program.uniform("u_halfWidth"),
                own.lineWidth / 2,
            );
            context.uniform4f(
                program.uniform("u_color"),
                color[0] / 255,
                color[1] / 255,
                color[2] / 255,
                alpha,
            );
            bindValues(
                context,
                program,
                upload,
                ["a_fromHi", "a_fromLo"],
                0,
                1,
            );
            bindValues(context, program, upload, ["a_toHi", "a_toLo"], 1, 1);
            context.drawArraysInstanced(
                context.TRIANGLE_STRIP,
                0,
                4,
                count - 1,
            );
            drawn += count;
        }
        return drawn;
    };

    /** Paints when anything drawn changed since the last paint. */
    const paintIfChanged = () => {
        const all = engine.get("view");
        const series = all.series.filter((entry) => kinds.includes(entry.kind));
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
            ...series.flatMap((entry: SeriesView) => [
                entry.seriesId,
                all.axisBy[entry.xAxisId],
                all.axisBy[entry.yAxisId],
                entry.buffers,
            ]),
            all.plot,
            all.width,
            all.height,
            pixelRatio,
            current,
            selectedIds,
            selection.length > 0,
            force,
        ];
        if (sameKey(key, painted)) return;
        if (!setUp() || !gl) return;
        painted = key;
        const context = gl;
        const started = host.now();
        const store = backingStore(all.width, all.height, pixelRatio);
        if (canvas.width !== store.width) canvas.width = store.width;
        if (canvas.height !== store.height) canvas.height = store.height;
        context.viewport(0, 0, store.width, store.height);
        context.disable(context.SCISSOR_TEST);
        context.clearColor(0, 0, 0, 0);
        context.clear(context.COLOR_BUFFER_BIT);
        if (all.width <= 0 || all.height <= 0) return;
        const { plot } = all;
        // the plot, in device pixels from the bottom
        const left = Math.round(plot.x * store.scaleX);
        const right = Math.round((plot.x + plot.width) * store.scaleX);
        const top = Math.round(plot.y * store.scaleY);
        const bottom = Math.round((plot.y + plot.height) * store.scaleY);
        context.enable(context.SCISSOR_TEST);
        context.scissor(
            left,
            store.height - bottom,
            right - left,
            bottom - top,
        );
        context.enable(context.BLEND);
        context.blendFunc(context.ONE, context.ONE_MINUS_SRC_ALPHA);
        context.bindVertexArray(vao);
        const selecting = selection.length > 0;
        const selected = new Set(selection.map((point) => point.seriesId));
        drawnIds = new Set(series.map((entry) => entry.seriesId));
        const drawn = draw(context, { ...all, series }, current, (seriesId) =>
            selecting && !selected.has(seriesId)
                ? current.unselectedOpacity
                : 1,
        );
        context.bindVertexArray(null);
        stats = {
            ...stats,
            paintMs: host.now() - started,
            paints: stats.paints + 1,
            points: drawn,
            pending: arriving().length > 0,
        };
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
    const stopContext = host.observeContext(
        canvas,
        () => {
            lost = true;
            gl = null;
            programs = undefined;
            vao = null;
            uploads.clear();
            stats = { ...stats, contextLosses: stats.contextLosses + 1 };
        },
        () => {
            lost = false;
            force += 1;
            paintIfChanged();
        },
    );
    paintIfChanged();

    return {
        get: ((key: keyof WebglPainterGetMap) => {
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
        }) as WebglPainter["get"],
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
                    return {
                        ok: false,
                        error: {
                            code: "unknown_command",
                            message: `No painter action "${action as string}"`,
                        },
                    };
            }
        },
        destroy: () => {
            stopEngine();
            stopRatio();
            stopTheme();
            stopContext();
            if (frame !== undefined) host.cancelFrame(frame);
            frame = undefined;
            if (uploadFrame !== undefined) host.cancelFrame(uploadFrame);
            uploadFrame = undefined;
            if (gl && !lost) {
                for (const upload of uploads.values())
                    gl.deleteBuffer(upload.buffer);
                if (vao) gl.deleteVertexArray(vao);
                if (programs) {
                    gl.deleteProgram(programs.points.program);
                    gl.deleteProgram(programs.lines.program);
                }
            }
            programs = undefined;
            uploads.clear();
        },
    };
}
