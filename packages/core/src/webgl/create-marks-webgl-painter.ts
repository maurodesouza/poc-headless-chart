// The WebGL painter of a layout's marks (Epic G, #39): any family's mark buffers, tessellated
// once per buffers and looks (`tessellateBuffers`) and uploaded in chunks, then every frame only
// uniforms: the view transform. A zoom, a pan or a camera step of a buffer layout re-uploads
// nothing. A batch fills once per pixel (the stencil keeps a canvas
// path's single fill), and a polygon fills even-odd through the stencil. The look is the app's
// `style` function, as `createMarksPainter`'s; the hovered, focused and selected marks stay in
// the SVG overlay (`Chart.Marks hovered`, `selected`).

import {
    hasLogSpace,
    identityTransform,
    isStraight,
    logSpaceKey,
    logSpacePlacement,
    logSpaceTransform,
    sameTransform,
    sizeFactor,
    type ViewTransform,
    yInPixelsTransform,
} from "../coord/view-transform.ts";
import type { ChartEngine } from "../engine/chart-engine.ts";
import { backingStore } from "../geometry/backing-store.ts";
import { marksToBuffers } from "../marks/create-mark-buffers-builder.ts";
import type { Mark } from "../marks/mark.ts";
import type { MarkBuffers } from "../marks/mark-buffers.ts";
import type { MarkStyle, Rgba } from "../marks/mark-style.ts";
import { materializeMark } from "../marks/materialize-mark.ts";
import { type BufferLooks, resolveLooks } from "../marks/resolve-looks.ts";
import {
    CIRCLE_FRAGMENT,
    CIRCLE_VERTEX,
    FILL_VERTEX,
    FLAT_FRAGMENT,
    SEGMENT_FRAGMENT,
    SEGMENT_VERTEX,
} from "./marks-programs.ts";
import {
    FILL_FLOATS,
    type GeometryBatch,
    type Tessellation,
    tessellateBuffers,
} from "./tessellate-buffers.ts";
import { type WebglCanvas, type WebglHost, webglHostOf } from "./webgl-host.ts";
import { createProgram, type Program } from "./webgl-programs.ts";

export interface MarksWebglPainterOptions {
    readonly engine: ChartEngine;
    readonly canvas: WebglCanvas;
    /**
     * a mark's look, or null to skip it; keep the returned objects few (they key the batches).
     * Called once per mark when the buffers or the style change (Epic G), with one cursor moved
     * from mark to mark: read its fields (series, index, part, value, depth, tone, fields), never
     * keep it or compare it by identity; its places are the layout's own units, not pixels.
     */
    readonly style: (mark: Mark) => MarkStyle | null;
    /** default: the canvas' window */
    readonly host?: WebglHost;
}

export interface MarksWebglPaintStats {
    readonly paints: number;
    readonly paintMs: number;
    /** tessellations (a new layout or look), and their time */
    readonly tessellations: number;
    readonly tessellateMs: number;
    /** geometry uploads started, and whether one is still arriving in chunks */
    readonly uploads: number;
    readonly pending: boolean;
    /** the last paint's batches and draw calls */
    readonly batches: number;
    readonly drawCalls: number;
    /** frames that only set the transform's uniforms (a viewport step) */
    readonly uniformSteps: number;
    readonly contextLosses: number;
    readonly supported: boolean;
}

export interface MarksWebglPainter {
    repaint(): void;
    setStyle(style: MarksWebglPainterOptions["style"]): void;
    stats(): MarksWebglPaintStats;
    destroy(): void;
}

/** floats uploaded per chunk (4 MB), a frame at a time past it (decision 59) */
const UPLOAD_CHUNK = 1 << 20;
const STENCIL_IDS = 127;
const FILL_ATTRIBUTES = [
    ["a_position", 2, 0],
    ["a_offset", 2, 8],
    ["a_pixel", 2, 16],
] as const;
const segmentAttributes = (at: number) =>
    [
        ["a_from", 2, at],
        ["a_fromOffset", 2, at + 8],
        ["a_to", 2, at + 16],
        ["a_toOffset", 2, at + 24],
    ] as const;

interface Uploaded {
    /** what it was tessellated from: new buffers or new looks tessellate again */
    readonly buffers: MarkBuffers;
    readonly looks: BufferLooks;
    readonly tessellation: Tessellation;
    readonly fills: WebGLBuffer;
    readonly circles: WebGLBuffer;
    readonly segments: WebGLBuffer;
    /** floats of each stream on the GPU so far */
    done: { fills: number; circles: number; segments: number };
}

export function createMarksWebglPainter(
    options: MarksWebglPainterOptions,
): MarksWebglPainter {
    const { engine, canvas } = options;
    const host = options.host ?? webglHostOf(canvas);
    let style = options.style;
    let gl: WebGL2RenderingContext | null = null;
    let programs:
        | { fill: Program; circle: Program; segment: Program }
        | undefined;
    let vao: WebGLVertexArrayObject | null = null;
    let lost = false;
    let looks:
        | { buffers: MarkBuffers; style: unknown; looks: BufferLooks }
        | undefined;
    let uploaded: Uploaded | undefined;
    let colors = new Map<string, Rgba | null>();
    let stats: MarksWebglPaintStats = {
        paints: 0,
        paintMs: 0,
        tessellations: 0,
        tessellateMs: 0,
        uploads: 0,
        pending: false,
        batches: 0,
        drawCalls: 0,
        uniformSteps: 0,
        contextLosses: 0,
        supported: true,
    };
    let last: { buffers: MarkBuffers; key: string } | undefined;
    let uploadFrame: number | undefined;

    const setUp = (): boolean => {
        if (lost || !stats.supported) return false;
        if (gl && programs) return true;
        gl = host.context(canvas);
        if (!gl) {
            stats = { ...stats, supported: false };
            return false;
        }
        try {
            programs = {
                fill: createProgram(gl, FILL_VERTEX, FLAT_FRAGMENT),
                circle: createProgram(gl, CIRCLE_VERTEX, CIRCLE_FRAGMENT),
                segment: createProgram(gl, SEGMENT_VERTEX, SEGMENT_FRAGMENT),
            };
        } catch {
            gl = null;
            stats = { ...stats, supported: false };
            return false;
        }
        vao = gl.createVertexArray();
        uploaded = undefined;
        return true;
    };

    const looksOf = (buffers: MarkBuffers) => {
        if (!looks || looks.buffers !== buffers || looks.style !== style) {
            looks = { buffers, style, looks: resolveLooks(buffers, style) };
        }
        return looks.looks;
    };

    const colorOf = (value: string | undefined, opacity: number) => {
        if (value === undefined) return undefined;
        let color = colors.get(value);
        if (color === undefined) {
            color = host.parseColor(value) ?? null;
            colors.set(value, color);
        }
        if (!color) return undefined;
        return [
            color[0] / 255,
            color[1] / 255,
            color[2] / 255,
            color[3] * opacity,
        ] as const;
    };

    /** uploads what is left of the streams, within one chunk per stream */
    const uploadChunk = (context: WebGL2RenderingContext, target: Uploaded) => {
        const streams = [
            ["fills", target.fills],
            ["circles", target.circles],
            ["segments", target.segments],
        ] as const;
        for (const [name, buffer] of streams) {
            const data = target.tessellation[name];
            const from = target.done[name];
            if (from >= data.length) continue;
            const to = Math.min(data.length, from + UPLOAD_CHUNK);
            context.bindBuffer(context.ARRAY_BUFFER, buffer);
            context.bufferSubData(
                context.ARRAY_BUFFER,
                from * 4,
                data.subarray(from, to),
            );
            target.done[name] = to;
        }
    };
    const arriving = (target: Uploaded | undefined) =>
        target !== undefined &&
        (target.done.fills < target.tessellation.fills.length ||
            target.done.circles < target.tessellation.circles.length ||
            target.done.segments < target.tessellation.segments.length);

    const geometryOf = (
        context: WebGL2RenderingContext,
        buffers: MarkBuffers,
        current: BufferLooks,
    ): Uploaded | undefined => {
        if (uploaded?.buffers === buffers && uploaded.looks === current) {
            return uploaded;
        }
        const started = host.now();
        const tessellation = tessellateBuffers(buffers, current);
        stats = {
            ...stats,
            tessellations: stats.tessellations + 1,
            tessellateMs: host.now() - started,
            uploads: stats.uploads + 1,
        };
        if (uploaded) {
            context.deleteBuffer(uploaded.fills);
            context.deleteBuffer(uploaded.circles);
            context.deleteBuffer(uploaded.segments);
        }
        const make = (data: Float32Array) => {
            const buffer = context.createBuffer();
            context.bindBuffer(context.ARRAY_BUFFER, buffer);
            context.bufferData(
                context.ARRAY_BUFFER,
                Math.max(4, data.length * 4),
                context.STATIC_DRAW,
            );
            return buffer as WebGLBuffer;
        };
        uploaded = {
            buffers,
            looks: current,
            tessellation,
            fills: make(tessellation.fills),
            circles: make(tessellation.circles),
            segments: make(tessellation.segments),
            done: { fills: 0, circles: 0, segments: 0 },
        };
        uploadChunk(context, uploaded);
        return uploaded;
    };

    const scheduleUploads = () => {
        uploadFrame ??= host.requestFrame(() => {
            uploadFrame = undefined;
            if (!gl || lost || !uploaded) return;
            uploadChunk(gl, uploaded);
            paint(true);
        });
    };

    const setTransform = (
        context: WebGL2RenderingContext,
        program: Program,
        transform: ViewTransform,
        tessellation: Tessellation,
        width: number,
        height: number,
    ) => {
        const { x, y } = transform;
        context.uniform2f(program.uniform("u_k"), x.k, y.k);
        context.uniform2f(
            program.uniform("u_t"),
            x.t + x.k * tessellation.originX,
            y.t + y.k * tessellation.originY,
        );
        context.uniform2f(program.uniform("u_viewport"), width, height);
        context.uniform1f(program.uniform("u_size"), sizeFactor(transform));
    };

    const bindStream = (
        context: WebGL2RenderingContext,
        program: Program,
        buffer: WebGLBuffer,
        attributes: readonly (readonly [string, number, number])[],
        stride: number,
        divisor: number,
    ) => {
        context.bindBuffer(context.ARRAY_BUFFER, buffer);
        for (const [name, size, offset] of attributes) {
            const location = program.attribute(name);
            if (location < 0) continue;
            context.enableVertexAttribArray(location);
            context.vertexAttribPointer(
                location,
                size,
                context.FLOAT,
                false,
                stride,
                offset,
            );
            context.vertexAttribDivisor(location, divisor);
        }
    };

    /**
     * A log axis is a pair of uniforms over log space: its marks are placed there on the CPU once
     * (per buffers and log axes), and a step is uniforms again. Another curved transform, or a run
     * whose y is pixels under one, is placed in pixels on the CPU at every step (the canvas maps
     * them per vertex as it draws).
     */
    let placed:
        | {
              from: MarkBuffers;
              key: string;
              transform: ViewTransform;
              buffers: MarkBuffers;
          }
        | undefined;
    const placeAll = (buffers: MarkBuffers, transform: ViewTransform) => {
        const marks: Mark[] = [];
        for (const run of buffers.runs) {
            for (let i = 0; i < run.length; i++) {
                marks.push(materializeMark(buffers, run, i, transform));
            }
        }
        return marksToBuffers(marks);
    };
    const straightOf = (source: {
        buffers: MarkBuffers;
        transform: ViewTransform;
    }) => {
        if (isStraight(source.transform)) return source;
        if (
            hasLogSpace(source.transform) &&
            !source.buffers.runs.some((run) => run.yInPixels)
        ) {
            const key = `log ${logSpaceKey(source.transform)}`;
            if (placed?.from !== source.buffers || placed.key !== key) {
                placed = {
                    from: source.buffers,
                    key,
                    transform: source.transform,
                    buffers: placeAll(
                        source.buffers,
                        logSpacePlacement(source.transform),
                    ),
                };
            }
            return {
                buffers: placed.buffers,
                transform: logSpaceTransform(source.transform),
            };
        }
        if (
            placed?.from !== source.buffers ||
            placed.key !== "pixels" ||
            !sameTransform(placed.transform, source.transform)
        ) {
            placed = {
                from: source.buffers,
                key: "pixels",
                transform: source.transform,
                buffers: placeAll(source.buffers, source.transform),
            };
        }
        return { buffers: placed.buffers, transform: identityTransform() };
    };

    const paint = (force: boolean) => {
        const view = engine.get("view");
        const layout = view.layout;
        const pixelRatio = host.pixelRatio();
        const source = layout ? straightOf(layout) : undefined;
        const key = [
            view.width,
            view.height,
            pixelRatio,
            source?.transform.x.k,
            source?.transform.x.t,
            source?.transform.y.k,
            source?.transform.y.t,
        ].join();
        if (
            !force &&
            last?.buffers === source?.buffers &&
            last?.key === key &&
            looks?.style === style
        ) {
            return;
        }
        if (!setUp() || !gl || !programs) return;
        const context = gl;
        const started = host.now();
        const store = backingStore(view.width, view.height, pixelRatio);
        if (canvas.width !== store.width) canvas.width = store.width;
        if (canvas.height !== store.height) canvas.height = store.height;
        context.viewport(0, 0, store.width, store.height);
        context.disable(context.SCISSOR_TEST);
        context.clearColor(0, 0, 0, 0);
        context.clearStencil(0);
        context.stencilMask(0xff);
        context.clear(context.COLOR_BUFFER_BIT | context.STENCIL_BUFFER_BIT);
        if (!source || view.width <= 0 || view.height <= 0) {
            last = source ? { buffers: source.buffers, key } : undefined;
            return;
        }
        const current = looksOf(source.buffers);
        const sameGeometry =
            uploaded?.buffers === source.buffers && uploaded.looks === current;
        const geometry = geometryOf(context, source.buffers, current);
        if (!geometry) return;
        last = { buffers: source.buffers, key };
        const { tessellation } = geometry;
        context.enable(context.BLEND);
        context.blendFunc(context.ONE, context.ONE_MINUS_SRC_ALPHA);
        context.enable(context.STENCIL_TEST);
        context.bindVertexArray(vao);
        let drawCalls = 0;
        let stencilId = 0;
        /** a new stencil id: the next draws fill each pixel once */
        const once = () => {
            stencilId += 1;
            if (stencilId > STENCIL_IDS) {
                context.stencilMask(0x7f);
                context.clear(context.STENCIL_BUFFER_BIT);
                stencilId = 1;
            }
            context.stencilMask(0x7f);
            context.stencilFunc(context.NOTEQUAL, stencilId, 0x7f);
            context.stencilOp(context.KEEP, context.KEEP, context.REPLACE);
        };
        const use = (program: Program, batch: GeometryBatch) => {
            context.useProgram(program.program);
            setTransform(
                context,
                program,
                batch.yInPixels
                    ? yInPixelsTransform(source.transform)
                    : source.transform,
                tessellation,
                view.width,
                view.height,
            );
        };
        const color = (program: Program, rgba: readonly number[]) =>
            context.uniform4f(
                program.uniform("u_color"),
                rgba[0] as number,
                rgba[1] as number,
                rgba[2] as number,
                rgba[3] as number,
            );
        const done = geometry.done;
        const clamp = (
            start: number,
            count: number,
            floats: number,
            per: number,
        ) => Math.max(0, Math.min(count, Math.floor(floats / per) - start));
        for (const batch of tessellation.batches) {
            const look = current.table[batch.look - 1];
            if (!look) continue;
            const opacity = look.opacity ?? 1;
            const fill = colorOf(look.fill, opacity);
            const stroke = colorOf(look.stroke, opacity);
            const lineWidth = look.lineWidth ?? 1;
            const fills = clamp(
                batch.fill.start,
                batch.fill.count,
                done.fills,
                FILL_FLOATS,
            );
            const circles = clamp(
                batch.circles.start,
                batch.circles.count,
                done.circles,
                3,
            );
            const segments = clamp(
                batch.segments.start,
                batch.segments.count,
                done.segments,
                8,
            );
            if (fill && (fills > 0 || circles > 0)) {
                if (batch.cover) {
                    // even-odd: the fans flip the stencil's high bit, the cover fills where odd
                    const program = programs.fill;
                    use(program, batch);
                    bindStream(
                        context,
                        program,
                        geometry.fills,
                        FILL_ATTRIBUTES,
                        FILL_FLOATS * 4,
                        0,
                    );
                    if (batch.nonzero) {
                        // non-zero: the fans count their winding in the low bits (front faces
                        // up, back faces down), the cover fills where it is not zero; the ids
                        // the low bits held start over
                        context.stencilMask(0x7f);
                        context.clear(context.STENCIL_BUFFER_BIT);
                        stencilId = 0;
                        context.stencilFunc(context.ALWAYS, 0, 0x7f);
                        context.stencilOpSeparate(
                            context.FRONT,
                            context.KEEP,
                            context.KEEP,
                            context.INCR_WRAP,
                        );
                        context.stencilOpSeparate(
                            context.BACK,
                            context.KEEP,
                            context.KEEP,
                            context.DECR_WRAP,
                        );
                    } else {
                        context.stencilMask(0x80);
                        context.stencilFunc(context.ALWAYS, 0, 0x80);
                        context.stencilOp(
                            context.KEEP,
                            context.KEEP,
                            context.INVERT,
                        );
                    }
                    context.colorMask(false, false, false, false);
                    context.drawArrays(
                        context.TRIANGLES,
                        batch.fill.start,
                        fills,
                    );
                    context.colorMask(true, true, true, true);
                    if (batch.nonzero) {
                        context.stencilFunc(context.NOTEQUAL, 0, 0x7f);
                    } else {
                        context.stencilFunc(context.EQUAL, 0x80, 0x80);
                    }
                    context.stencilOp(context.KEEP, context.KEEP, context.ZERO);
                    color(program, fill);
                    context.drawArrays(
                        context.TRIANGLES,
                        batch.cover.start,
                        batch.cover.count,
                    );
                    drawCalls += 2;
                } else {
                    once();
                    if (fills > 0) {
                        const program = programs.fill;
                        use(program, batch);
                        bindStream(
                            context,
                            program,
                            geometry.fills,
                            FILL_ATTRIBUTES,
                            FILL_FLOATS * 4,
                            0,
                        );
                        color(program, fill);
                        context.drawArrays(
                            context.TRIANGLES,
                            batch.fill.start,
                            fills,
                        );
                        drawCalls += 1;
                    }
                    if (circles > 0) {
                        const program = programs.circle;
                        use(program, batch);
                        bindStream(
                            context,
                            program,
                            geometry.circles,
                            [
                                ["a_center", 2, batch.circles.start * 12],
                                ["a_radius", 1, batch.circles.start * 12 + 8],
                            ],
                            12,
                            1,
                        );
                        color(program, fill);
                        context.uniform1f(program.uniform("u_stroke"), 0);
                        context.uniform1f(program.uniform("u_lineWidth"), 0);
                        context.drawArraysInstanced(
                            context.TRIANGLE_STRIP,
                            0,
                            4,
                            circles,
                        );
                        drawCalls += 1;
                    }
                }
            }
            if (stroke && (segments > 0 || circles > 0)) {
                once();
                if (segments > 0) {
                    const program = programs.segment;
                    use(program, batch);
                    bindStream(
                        context,
                        program,
                        geometry.segments,
                        segmentAttributes(batch.segments.start * 32),
                        32,
                        1,
                    );
                    color(program, stroke);
                    context.uniform1f(
                        program.uniform("u_lineWidth"),
                        lineWidth,
                    );
                    context.drawArraysInstanced(
                        context.TRIANGLE_STRIP,
                        0,
                        4,
                        segments,
                    );
                    drawCalls += 1;
                }
                if (circles > 0) {
                    const program = programs.circle;
                    use(program, batch);
                    bindStream(
                        context,
                        program,
                        geometry.circles,
                        [
                            ["a_center", 2, batch.circles.start * 12],
                            ["a_radius", 1, batch.circles.start * 12 + 8],
                        ],
                        12,
                        1,
                    );
                    color(program, stroke);
                    context.uniform1f(program.uniform("u_stroke"), 1);
                    context.uniform1f(
                        program.uniform("u_lineWidth"),
                        lineWidth,
                    );
                    context.drawArraysInstanced(
                        context.TRIANGLE_STRIP,
                        0,
                        4,
                        circles,
                    );
                    drawCalls += 1;
                }
            }
        }
        context.disable(context.STENCIL_TEST);
        context.bindVertexArray(null);
        const pending = arriving(geometry);
        stats = {
            ...stats,
            paints: stats.paints + 1,
            paintMs: host.now() - started,
            batches: tessellation.batches.length,
            drawCalls,
            uniformSteps: stats.uniformSteps + (sameGeometry ? 1 : 0),
            pending,
        };
        if (pending) scheduleUploads();
    };

    const stopEngine = engine.subscribe((change) => {
        if (change === "view") paint(false);
    });
    let frame: number | undefined;
    const schedule = () => {
        frame ??= host.requestFrame(() => {
            frame = undefined;
            paint(true);
        });
    };
    const stopRatio = host.observePixelRatio(schedule);
    const stopTheme = host.observeTheme(() => {
        colors = new Map();
        schedule();
    });
    const stopContext = host.observeContext(
        canvas,
        () => {
            lost = true;
            gl = null;
            programs = undefined;
            vao = null;
            uploaded = undefined;
            stats = { ...stats, contextLosses: stats.contextLosses + 1 };
        },
        () => {
            lost = false;
            paint(true);
        },
    );
    paint(true);

    return {
        repaint: () => {
            // the app's style read again (an adapter's stable wrapper over a new function)
            looks = undefined;
            paint(true);
        },
        setStyle(next) {
            style = next;
            paint(true);
        },
        stats: () => stats,
        destroy() {
            stopEngine();
            stopRatio();
            stopTheme();
            stopContext();
            if (frame !== undefined) host.cancelFrame(frame);
            if (uploadFrame !== undefined) host.cancelFrame(uploadFrame);
            if (gl && !lost) {
                if (uploaded) {
                    gl.deleteBuffer(uploaded.fills);
                    gl.deleteBuffer(uploaded.circles);
                    gl.deleteBuffer(uploaded.segments);
                }
                if (vao) gl.deleteVertexArray(vao);
                if (programs) {
                    gl.deleteProgram(programs.fill.program);
                    gl.deleteProgram(programs.circle.program);
                    gl.deleteProgram(programs.segment.program);
                }
            }
            programs = undefined;
            uploaded = undefined;
        },
    };
}
