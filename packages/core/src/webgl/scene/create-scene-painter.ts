// The WebGL renderer of the 3D family: the scene layout's points (depth-tested point sprites) and
// surfaces (lit triangles coloured on the app's tone ramp), with the camera's matrix as the one
// uniform a turn changes. Positions are uploaded when a series' data or the cube's domains
// change, never on a turn or a zoom. The marks, the focus, the hover and the text stay in the DOM
// over it (decision 19), so the chart's accessibility never depends on WebGL; a page without
// WebGL2 shows the overlay and the data table.

import type { Rgba } from "../../canvas/raster-points.ts";
import type { ChartEngine } from "../../engine/chart-engine.ts";
import { backingStore } from "../../geometry/backing-store.ts";
import {
    type WebglCanvas,
    type WebglHost,
    webglHostOf,
} from "../webgl-host.ts";
import {
    createProgram,
    POINT_FRAGMENT,
    type Program,
} from "../webgl-programs.ts";
import type { SceneChartLayout, SceneSeries } from "./create-scene-layout.ts";

/** The scene's look, the app's colours (any CSS colour). */
export interface SceneStyle {
    /** a scatter series' colour */
    readonly color: (seriesId: string) => string;
    /** the surface's tone ramp, low to high (2 to 9 colours) */
    readonly tones: readonly string[];
    /** a scatter point's size, CSS pixels (default 5) */
    readonly pointSize?: number;
}

export interface ScenePainterOptions {
    readonly engine: ChartEngine;
    readonly layout: SceneChartLayout;
    readonly canvas: WebglCanvas;
    readonly style: SceneStyle;
    readonly host?: WebglHost;
}

export interface ScenePaintStats {
    readonly paints: number;
    readonly paintMs: number;
    readonly uploads: number;
    readonly contextLosses: number;
    readonly supported: boolean;
}

export interface ScenePainter {
    setStyle(style: SceneStyle): void;
    repaint(): void;
    stats(): ScenePaintStats;
    destroy(): void;
}

const SCENE_POINT_VERTEX = `#version 300 es
in vec3 a_position;
uniform mat4 u_matrix;
uniform float u_size;
void main() {
    gl_Position = u_matrix * vec4(a_position, 1.0);
    gl_PointSize = u_size;
}
`;

const SURFACE_VERTEX = `#version 300 es
in vec3 a_position;
in vec3 a_normal;
in float a_tone;
uniform mat4 u_matrix;
out vec3 v_normal;
out float v_tone;
void main() {
    gl_Position = u_matrix * vec4(a_position, 1.0);
    v_normal = a_normal;
    v_tone = a_tone;
}
`;

const SURFACE_FRAGMENT = `#version 300 es
precision highp float;
in vec3 v_normal;
in float v_tone;
uniform vec3 u_ramp[9];
uniform int u_steps;
out vec4 color;
void main() {
    float t = clamp(v_tone, 0.0, 1.0) * float(u_steps - 1);
    int i = int(floor(t));
    int j = min(i + 1, u_steps - 1);
    vec3 base = mix(u_ramp[i], u_ramp[j], fract(t));
    float shade = 0.6 + 0.4 * abs(dot(normalize(v_normal), normalize(vec3(0.3, 1.0, 0.5))));
    color = vec4(base * shade, 1.0);
}
`;

interface Uploaded {
    readonly scene: SceneSeries;
    readonly position: WebGLBuffer;
    readonly normal?: WebGLBuffer;
    readonly tone?: WebGLBuffer;
    readonly index?: WebGLBuffer;
}

/** Creates the 3D scene's WebGL painter. */
export function createScenePainter(options: ScenePainterOptions): ScenePainter {
    const { engine, layout, canvas } = options;
    const host = options.host ?? webglHostOf(canvas);
    let style = options.style;
    let gl: WebGL2RenderingContext | null = null;
    let programs: { points: Program; surface: Program } | undefined;
    let vao: WebGLVertexArrayObject | null = null;
    let lost = false;
    const uploads = new Map<string, Uploaded>();
    let colors:
        | {
              series: Map<string, Rgba | undefined>;
              ramp: Float32Array;
              steps: number;
          }
        | undefined;
    let stats: ScenePaintStats = {
        paints: 0,
        paintMs: 0,
        uploads: 0,
        contextLosses: 0,
        supported: true,
    };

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
                points: createProgram(gl, SCENE_POINT_VERTEX, POINT_FRAGMENT),
                surface: createProgram(gl, SURFACE_VERTEX, SURFACE_FRAGMENT),
            };
        } catch {
            gl = null;
            stats = { ...stats, supported: false };
            return false;
        }
        vao = gl.createVertexArray();
        uploads.clear();
        return true;
    };

    const readColors = () => {
        const tones = style.tones.length >= 2 ? style.tones : ["#ddd", "#333"];
        // at most nine: the shader's ramp
        const steps = Math.min(9, tones.length);
        const picked = Array.from(
            { length: steps },
            (_, i) =>
                tones[
                    Math.round(
                        (i * (tones.length - 1)) / Math.max(1, steps - 1),
                    )
                ] as string,
        );
        const ramp = new Float32Array(27);
        picked.forEach((tone, i) => {
            const rgba = host.parseColor(tone) ?? [0, 0, 0, 1];
            ramp.set([rgba[0] / 255, rgba[1] / 255, rgba[2] / 255], i * 3);
        });
        colors = { series: new Map(), ramp, steps: picked.length };
        return colors;
    };

    const buffer = (
        context: WebGL2RenderingContext,
        target: number,
        values: ArrayBufferView,
    ) => {
        const created = context.createBuffer();
        context.bindBuffer(target, created);
        context.bufferData(target, values, context.STATIC_DRAW);
        return created;
    };

    const uploadOf = (
        context: WebGL2RenderingContext,
        scene: SceneSeries,
    ): Uploaded => {
        const known = uploads.get(scene.seriesId);
        if (known?.scene === scene) return known;
        if (known) {
            for (const entry of [
                known.position,
                known.normal,
                known.tone,
                known.index,
            ])
                if (entry) context.deleteBuffer(entry);
        }
        const uploaded: Uploaded = {
            scene,
            position: buffer(context, context.ARRAY_BUFFER, scene.positions),
            ...(scene.normals
                ? {
                      normal: buffer(
                          context,
                          context.ARRAY_BUFFER,
                          scene.normals,
                      ),
                  }
                : {}),
            ...(scene.tones
                ? { tone: buffer(context, context.ARRAY_BUFFER, scene.tones) }
                : {}),
            ...(scene.triangles
                ? {
                      index: buffer(
                          context,
                          context.ELEMENT_ARRAY_BUFFER,
                          scene.triangles,
                      ),
                  }
                : {}),
        };
        uploads.set(scene.seriesId, uploaded);
        stats = { ...stats, uploads: stats.uploads + 1 };
        return uploaded;
    };

    const attribute = (
        context: WebGL2RenderingContext,
        program: Program,
        name: string,
        source: WebGLBuffer | undefined,
        size: number,
    ) => {
        const location = program.attribute(name);
        if (location < 0) return;
        if (!source) {
            context.disableVertexAttribArray(location);
            return;
        }
        context.bindBuffer(context.ARRAY_BUFFER, source);
        context.enableVertexAttribArray(location);
        context.vertexAttribPointer(location, size, context.FLOAT, false, 0, 0);
        context.vertexAttribDivisor(location, 0);
    };

    const paint = () => {
        // the view first: it is what computes the layout's scene
        const all = engine.get("view");
        const scene = layout.scene();
        if (!scene || !setUp() || !gl || !programs) return;
        const context = gl;
        const started = host.now();
        const ratio = host.pixelRatio();
        const store = backingStore(all.width, all.height, ratio);
        if (canvas.width !== store.width) canvas.width = store.width;
        if (canvas.height !== store.height) canvas.height = store.height;
        context.disable(context.SCISSOR_TEST);
        context.viewport(0, 0, store.width, store.height);
        context.clearColor(0, 0, 0, 0);
        context.clearDepth(1);
        context.clear(context.COLOR_BUFFER_BIT | context.DEPTH_BUFFER_BIT);
        const { plot } = scene;
        if (plot.width <= 0 || plot.height <= 0) return;
        const left = Math.round(plot.x * store.scaleX);
        const right = Math.round((plot.x + plot.width) * store.scaleX);
        const top = Math.round(plot.y * store.scaleY);
        const bottom = Math.round((plot.y + plot.height) * store.scaleY);
        context.viewport(
            left,
            store.height - bottom,
            right - left,
            bottom - top,
        );
        context.enable(context.SCISSOR_TEST);
        context.scissor(
            left,
            store.height - bottom,
            right - left,
            bottom - top,
        );
        context.enable(context.DEPTH_TEST);
        context.depthFunc(context.LEQUAL);
        context.enable(context.BLEND);
        context.blendFunc(context.ONE, context.ONE_MINUS_SRC_ALPHA);
        context.bindVertexArray(vao);
        const palette = colors ?? readColors();
        for (const series of scene.series) {
            const uploaded = uploadOf(context, series);
            const count = series.positions.length / 3;
            if (
                series.kind === "surface" &&
                uploaded.index &&
                series.triangles
            ) {
                const program = programs.surface;
                context.useProgram(program.program);
                context.uniformMatrix4fv(
                    program.uniform("u_matrix"),
                    false,
                    scene.camera.matrix,
                );
                context.uniform3fv(program.uniform("u_ramp"), palette.ramp);
                context.uniform1i(program.uniform("u_steps"), palette.steps);
                attribute(context, program, "a_position", uploaded.position, 3);
                attribute(context, program, "a_normal", uploaded.normal, 3);
                attribute(context, program, "a_tone", uploaded.tone, 1);
                context.bindBuffer(
                    context.ELEMENT_ARRAY_BUFFER,
                    uploaded.index,
                );
                context.drawElements(
                    context.TRIANGLES,
                    series.triangles.length,
                    context.UNSIGNED_INT,
                    0,
                );
                continue;
            }
            let color = palette.series.get(series.seriesId);
            if (!palette.series.has(series.seriesId)) {
                color = host.parseColor(style.color(series.seriesId));
                palette.series.set(series.seriesId, color);
            }
            if (!color) continue;
            const program = programs.points;
            context.useProgram(program.program);
            context.uniformMatrix4fv(
                program.uniform("u_matrix"),
                false,
                scene.camera.matrix,
            );
            const size = Math.max(
                1,
                Math.round((style.pointSize ?? 5) * ratio),
            );
            context.uniform1f(program.uniform("u_size"), size);
            context.uniform1f(program.uniform("u_round"), 1);
            context.uniform4f(
                program.uniform("u_color"),
                color[0] / 255,
                color[1] / 255,
                color[2] / 255,
                color[3],
            );
            attribute(context, program, "a_position", uploaded.position, 3);
            context.drawArrays(context.POINTS, 0, count);
        }
        context.bindVertexArray(null);
        context.disable(context.DEPTH_TEST);
        stats = {
            ...stats,
            paints: stats.paints + 1,
            paintMs: host.now() - started,
        };
    };

    const stopEngine = engine.subscribe((change) => {
        if (change === "view") paint();
    });
    let frame: number | undefined;
    const schedule = () => {
        frame ??= host.requestFrame(() => {
            frame = undefined;
            paint();
        });
    };
    const stopRatio = host.observePixelRatio(schedule);
    const stopTheme = host.observeTheme(() => {
        colors = undefined;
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
            paint();
        },
    );
    paint();

    return {
        setStyle(next) {
            style = next;
            colors = undefined;
            paint();
        },
        repaint: paint,
        stats: () => stats,
        destroy() {
            stopEngine();
            stopRatio();
            stopTheme();
            stopContext();
            if (frame !== undefined) host.cancelFrame(frame);
            if (gl && !lost) {
                for (const entry of uploads.values()) {
                    for (const item of [
                        entry.position,
                        entry.normal,
                        entry.tone,
                        entry.index,
                    ])
                        if (item) gl.deleteBuffer(item);
                }
                if (vao) gl.deleteVertexArray(vao);
                if (programs) {
                    gl.deleteProgram(programs.points.program);
                    gl.deleteProgram(programs.surface.program);
                }
            }
            uploads.clear();
            programs = undefined;
        },
    };
}
