// The 3D family (Q8): a scatter (`scatter-3d`: x, y and the field `z`) and a surface (`surface`:
// a grid of heights, row by row: x and the field `z` place a vertex, y is its height; a row ends
// where z changes). The data's three extents are fitted into a unit cube (x across, y up, z in
// depth) seen by the orbit camera (`camera.*`, model state: a gesture's steps are transient, its
// end one commit). The WebGL scene painter draws the points and the surface from `scene()`; the
// marks the layout hands the engine are the same points projected on the CPU, so the hover (a
// projected spatial index, the nearest first), the focus, the selection and the data table work
// as on any chart. The guides are the cube's edges and its three axes' ticks, projected for an
// SVG overlay with the app's labels.
//
// What does not translate: a point hidden behind others is still focusable and announced, but
// it is not visible until the camera turns; depth is read from the announced values, not seen.
// The data table is the full alternative (catalogue.md, Q8).
import {
    cameraOf,
    createCameraCommands,
} from "../../camera/camera-commands.ts";
import { identityTransform } from "../../coord/view-transform.ts";
import type { ChartData, StoredSeries } from "../../data/create-chart-data.ts";
import type { AnnouncedChange } from "../../keyboard/announcement.ts";
import { KEYBOARD_META } from "../../keyboard/announcement.ts";
import type { KeymapEntry } from "../../keyboard/keymap.ts";
import { keymapOf } from "../../keyboard/keymap.ts";
import { navigateGroups } from "../../keyboard/navigate-groups.ts";
import type {
    BufferLayout,
    ChartLayout,
    LayoutInput,
} from "../../marks/chart-layout.ts";
import type { Guide } from "../../marks/mark.ts";
import type { CircleRun, MarkRun } from "../../marks/mark-buffers.ts";
import type {
    Camera,
    PointRef,
    SeriesDescriptor,
} from "../../model/chart-types.ts";
import { createSequentialScale } from "../../scale/create-sequential-scale.ts";
import type { Range } from "../../scale/range.ts";
import { linearTicks } from "../../tick/linear-ticks.ts";
import { createCamera, type SceneCamera } from "./create-camera.ts";

export interface SceneLayoutOptions {
    /** the camera's home view (default: from the front right, a little above) */
    readonly home?: Camera;
    /** a scatter point's radius, pixels, for the hover and the focus (default 4) */
    readonly pointRadius?: number;
    /** ticks per axis (default 5) */
    readonly ticks?: number;
    /** the surface's colour scale: tones and curve (default 9, linear) */
    readonly steps?: number;
    readonly curve?: "linear" | "sqrt" | "log";
}

/** One series as the WebGL scene draws it: positions in the unit cube. */
export interface SceneSeries {
    readonly seriesId: string;
    readonly kind: "scatter-3d" | "surface";
    /** `[x, y, z]` per point, in the cube */
    readonly positions: Float32Array;
    /** the surface's tone per vertex (0 to 1), and its normals */
    readonly tones?: Float32Array;
    readonly normals?: Float32Array;
    /** the surface's triangles (vertex indexes) */
    readonly triangles?: Uint32Array;
    readonly revision: number;
}

/** What the scene painter draws from: the camera, the plot, the series. */
export interface Scene {
    readonly camera: SceneCamera;
    readonly plot: { x: number; y: number; width: number; height: number };
    readonly series: readonly SceneSeries[];
    /** the selection's points, to draw them over the rest */
    readonly selected: readonly PointRef[];
}

export interface SceneChartLayout extends ChartLayout {
    /** the last view's scene (the painter's input), or null before the first view */
    scene(): Scene | null;
    /** points projected on the CPU so far: only when the marks are read, never on a camera step */
    projected(): number;
}

const KEY_ZOOM = 0.8;
const KEY_TURN = (15 * Math.PI) / 180;
const WHEEL_SPEED = 0.0015;
/** radians per pixel of a drag */
const DRAG_TURN = 0.008;

const DEFAULT_HOME: Camera = Object.freeze({
    yaw: 0.65,
    pitch: 0.45,
    distance: 4.6,
    target: Object.freeze([0, 0, 0]) as unknown as Camera["target"],
});

/** The 3D keymap: the cartesian walk, Shift and an arrow to turn, 0 to go home. */
function sceneKeymap(direction: "ltr" | "rtl"): readonly KeymapEntry[] {
    const forward = direction === "rtl" ? "ArrowLeft" : "ArrowRight";
    const back = direction === "rtl" ? "ArrowRight" : "ArrowLeft";
    return keymapOf(
        direction,
        [
            { key: forward, shift: true, action: "orbit-right" },
            { key: back, shift: true, action: "orbit-left" },
            { key: "ArrowUp", shift: true, action: "orbit-up" },
            { key: "ArrowDown", shift: true, action: "orbit-down" },
            { key: "ArrowUp", shift: false, action: "previous-series" },
            { key: "ArrowDown", shift: false, action: "next-series" },
            { key: "0", action: "reset-view" },
        ],
        ["pan-forward", "pan-back"],
    );
}

const union = (
    a: Range | undefined,
    b: Range | undefined,
): Range | undefined =>
    !a ? b : !b ? a : [Math.min(a[0], b[0]), Math.max(a[1], b[1])];

function fieldRange(
    values: Float64Array | undefined,
    length: number,
): Range | undefined {
    if (!values) return undefined;
    let low = Number.POSITIVE_INFINITY;
    let high = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < length; i++) {
        const value = values[i] as number;
        if (value < low) low = value;
        if (value > high) high = value;
    }
    return low <= high ? [low, high] : undefined;
}

/** A surface's row length: where its z first changes. */
function columnsOf(z: Float64Array, length: number): number {
    for (let i = 1; i < length; i++) if (z[i] !== z[0]) return i;
    return length;
}

/** Creates the 3D family's layout. */
export function createSceneLayout(
    options: SceneLayoutOptions = {},
): SceneChartLayout {
    const home = options.home ?? DEFAULT_HOME;
    const pointRadius = options.pointRadius ?? 4;
    const tickCount = options.ticks ?? 5;
    const commands = createCameraCommands(home, {
        minDistance: home.distance / 3,
        maxDistance: home.distance * 3,
    });
    let last: Scene | null = null;
    let groups: PointRef[][] = [];
    // the cube's positions of a series, kept while its data and the domains do not change
    const cache = new Map<
        string,
        { key: readonly unknown[]; scene: SceneSeries }
    >();

    const domainsOf = (input: LayoutInput) => {
        let x: Range | undefined;
        let y: Range | undefined;
        let z: Range | undefined;
        for (const series of input.state.series) {
            if (
                series.hidden ||
                (series.kind !== "scatter-3d" && series.kind !== "surface")
            )
                continue;
            const stored = input.data.get(series.id);
            if (!stored?.extent) continue;
            x = union(x, stored.extent.x);
            y = union(y, stored.extent.y);
            z = union(z, fieldRange(stored.fields?.z, stored.length));
        }
        const widen = (range: Range | undefined): Range =>
            !range
                ? [0, 1]
                : range[0] === range[1]
                  ? [range[0] - 0.5, range[1] + 0.5]
                  : range;
        return { x: widen(x), y: widen(y), z: widen(z) };
    };

    const sceneSeriesOf = (
        seriesId: string,
        kind: "scatter-3d" | "surface",
        data: ChartData,
        domains: { x: Range; y: Range; z: Range },
    ): SceneSeries | undefined => {
        const stored = data.get(seriesId);
        if (!stored) return undefined;
        const key = [
            stored,
            domains.x[0],
            domains.x[1],
            domains.y[0],
            domains.y[1],
            domains.z[0],
            domains.z[1],
        ];
        const known = cache.get(seriesId);
        if (known?.key.every((value, i) => Object.is(value, key[i])))
            return known.scene;
        const n = stored.length;
        const zs = stored.fields?.z ?? new Float64Array(n);
        const to = (value: number, [d0, d1]: Range) =>
            ((value - d0) / (d1 - d0)) * 2 - 1;
        const positions = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) {
            positions[3 * i] = to(stored.x[i] as number, domains.x);
            positions[3 * i + 1] = to(stored.y[i] as number, domains.y);
            positions[3 * i + 2] = to(zs[i] as number, domains.z);
        }
        let scene: SceneSeries = {
            seriesId,
            kind,
            positions,
            revision: stored.revision,
        };
        if (kind === "surface") {
            const columns = columnsOf(zs, n);
            const rows = Math.floor(n / columns);
            const tone = createSequentialScale({
                domain: domains.y,
                ...(options.steps !== undefined
                    ? { steps: options.steps }
                    : {}),
                ...(options.curve !== undefined
                    ? { curve: options.curve }
                    : {}),
            });
            const tones = new Float32Array(n);
            for (let i = 0; i < n; i++)
                tones[i] = tone.tone(stored.y[i] as number) || 0;
            const triangles = new Uint32Array(
                Math.max(0, (rows - 1) * (columns - 1) * 6),
            );
            let t = 0;
            for (let r = 0; r + 1 < rows; r++) {
                for (let c = 0; c + 1 < columns; c++) {
                    const a = r * columns + c;
                    const b = a + 1;
                    const d = a + columns;
                    const e = d + 1;
                    triangles.set([a, d, b, b, d, e], t);
                    t += 6;
                }
            }
            // normals from the neighbours (central differences on the grid)
            const normals = new Float32Array(n * 3);
            const at = (r: number, c: number, axis: number) =>
                positions[
                    3 *
                        (Math.max(0, Math.min(rows - 1, r)) * columns +
                            Math.max(0, Math.min(columns - 1, c))) +
                        axis
                ] as number;
            for (let r = 0; r < rows; r++) {
                for (let c = 0; c < columns; c++) {
                    const ux = at(r, c + 1, 0) - at(r, c - 1, 0);
                    const uy = at(r, c + 1, 1) - at(r, c - 1, 1);
                    const uz = at(r, c + 1, 2) - at(r, c - 1, 2);
                    const vx = at(r + 1, c, 0) - at(r - 1, c, 0);
                    const vy = at(r + 1, c, 1) - at(r - 1, c, 1);
                    const vz = at(r + 1, c, 2) - at(r - 1, c, 2);
                    let nx = vy * uz - vz * uy;
                    let ny = vz * ux - vx * uz;
                    let nz = vx * uy - vy * ux;
                    if (ny < 0) {
                        nx = -nx;
                        ny = -ny;
                        nz = -nz;
                    }
                    const length = Math.hypot(nx, ny, nz) || 1;
                    normals.set(
                        [nx / length, ny / length, nz / length],
                        3 * (r * columns + c),
                    );
                }
            }
            scene = { ...scene, tones, normals, triangles };
        }
        cache.set(seriesId, { key, scene });
        return scene;
    };

    /** points projected on the CPU so far (a report and a test: a camera step projects none) */
    let projectedPoints = 0;

    /** the scene the painter draws, for the state now: no projection, the camera as uniforms */
    function sceneOf(input: LayoutInput): {
        camera: SceneCamera;
        visible: SeriesDescriptor[];
        series: SceneSeries[];
    } {
        const { state, data, plot } = input;
        const camera = createCamera(cameraOf(state, home), plot);
        const domains = domainsOf(input);
        const visible = state.series.filter(
            (entry) =>
                !entry.hidden &&
                (entry.kind === "scatter-3d" || entry.kind === "surface"),
        );
        const series: SceneSeries[] = [];
        for (const entry of visible) {
            const scene = sceneSeriesOf(
                entry.id,
                entry.kind as "scatter-3d" | "surface",
                data,
                domains,
            );
            if (scene) series.push(scene);
        }
        last = { camera, plot, series, selected: state.selection };
        return { camera, visible, series };
    }

    /**
     * The scene's points as buffers (Epic H, #43): one circle run per kind, its columns projected
     * on the CPU only when first read (a hover, the focus, the data table, `Chart.Marks`), far
     * points first. A camera step makes new buffers and projects nothing: the WebGL painter draws
     * the scene with the camera as uniforms, and the engine builds the index at rest (decision 49
     * revisited). The guides (the cube's edges, the axes' ticks) are a few dozen points,
     * projected at once.
     */
    function buffers(input: LayoutInput): BufferLayout {
        const { data, plot } = input;
        const { camera, visible, series } = sceneOf(input);
        const domains = domainsOf(input);
        const seriesIds: string[] = [];
        const nextGroups: PointRef[][] = [];
        const runs: MarkRun[] = [];
        for (const kind of ["scatter-3d", "surface"] as const) {
            const members: {
                series: number;
                scene: SceneSeries;
                stored: StoredSeries;
                columns: number;
            }[] = [];
            let length = 0;
            for (const entry of visible) {
                if (entry.kind !== kind) continue;
                const scene = series.find((item) => item.seriesId === entry.id);
                const stored = data.get(entry.id);
                if (!scene || !stored) continue;
                const n = stored.length;
                const zs = stored.fields?.z;
                const columns =
                    kind === "surface"
                        ? columnsOf(zs ?? new Float64Array(n), n)
                        : n;
                members.push({
                    series: seriesIds.length,
                    scene,
                    stored,
                    columns,
                });
                seriesIds.push(entry.id);
                // a scatter is one group; a surface's rows are groups (Up and Down change row)
                let row: PointRef[] = [];
                for (let i = 0; i < n; i++) {
                    const p = scene.positions;
                    const finite = Number.isFinite(
                        (p[3 * i] as number) +
                            (p[3 * i + 1] as number) +
                            (p[3 * i + 2] as number),
                    );
                    if (finite) {
                        row.push({ seriesId: entry.id, index: i });
                        length += 1;
                    }
                    if (kind === "surface" && (i + 1) % columns === 0) {
                        nextGroups.push(row);
                        row = [];
                    }
                }
                if (row.length > 0) nextGroups.push(row);
            }
            if (length === 0) continue;
            const radius = kind === "surface" ? 3 : pointRadius;
            let columns:
                | {
                      series: Float64Array;
                      index: Float64Array;
                      cx: Float64Array;
                      cy: Float64Array;
                      value: Float64Array;
                      tone: Float64Array;
                      fields: { [name: string]: Float64Array };
                  }
                | undefined;
            // projected, depth sorted, on the first read of any column
            const project = () => {
                if (columns) return columns;
                const entries: { s: number; i: number; depth: number }[] = [];
                for (const member of members) {
                    const p = member.scene.positions;
                    for (let i = 0; i < member.stored.length; i++) {
                        const px = p[3 * i] as number;
                        const py = p[3 * i + 1] as number;
                        const pz = p[3 * i + 2] as number;
                        if (!Number.isFinite(px + py + pz)) continue;
                        entries.push({
                            s: member.series,
                            i,
                            depth: camera.depthOf(px, py, pz),
                        });
                    }
                }
                // far marks first: a hit (the later on a tie) and the overlay pick the nearest
                entries.sort((a, b) => b.depth - a.depth);
                const n = entries.length;
                const out = {
                    series: new Float64Array(n),
                    index: new Float64Array(n),
                    cx: new Float64Array(n),
                    cy: new Float64Array(n),
                    value: new Float64Array(n),
                    tone: new Float64Array(n),
                    fields: (kind === "surface"
                        ? {
                              z: new Float64Array(n),
                              row: new Float64Array(n),
                              column: new Float64Array(n),
                          }
                        : { z: new Float64Array(n) }) as {
                        [name: string]: Float64Array;
                    },
                };
                entries.forEach((entry, k) => {
                    const member = members.find(
                        (item) => item.series === entry.s,
                    ) as (typeof members)[number];
                    const p = member.scene.positions;
                    const i = entry.i;
                    const at = camera.project(
                        p[3 * i] as number,
                        p[3 * i + 1] as number,
                        p[3 * i + 2] as number,
                    );
                    out.series[k] = entry.s;
                    out.index[k] = i;
                    out.cx[k] = at ? at[0] : Number.NaN;
                    out.cy[k] = at ? at[1] : Number.NaN;
                    out.value[k] = member.stored.y[i] as number;
                    out.tone[k] = (member.scene.tones?.[i] ?? 0) as number;
                    const z = member.stored.fields?.z?.[i] as number;
                    (out.fields.z as Float64Array)[k] = z;
                    if (kind === "surface") {
                        (out.fields.row as Float64Array)[k] = Math.floor(
                            i / member.columns,
                        );
                        (out.fields.column as Float64Array)[k] =
                            i % member.columns;
                    }
                });
                projectedPoints += n;
                columns = out;
                return out;
            };
            const run = {
                kind: "circle" as const,
                length,
                part: 0,
                r: radius,
                get series() {
                    return project().series;
                },
                get index() {
                    return project().index;
                },
                get anchorX() {
                    return project().cx;
                },
                get anchorY() {
                    return project().cy;
                },
                get cx() {
                    return project().cx;
                },
                get cy() {
                    return project().cy;
                },
                get value() {
                    return project().value;
                },
                get fields() {
                    return project().fields;
                },
            };
            if (kind === "surface") {
                Object.defineProperty(run, "tone", {
                    get: () => project().tone,
                    enumerable: true,
                });
            }
            runs.push(run as CircleRun);
        }
        groups = nextGroups;

        const guides: Guide[] = [];
        const corner = (x: number, y: number, z: number) =>
            camera.project(x, y, z);
        const edge = (
            index: number,
            a: readonly [number, number, number],
            b: readonly [number, number, number],
        ) => {
            const p = corner(...a);
            const q = corner(...b);
            if (!p || !q) return;
            guides.push({
                kind: "box",
                index,
                shape: {
                    type: "polyline",
                    points: Float64Array.of(p[0], p[1], q[0], q[1]),
                    width: 1,
                },
                x: (p[0] + q[0]) / 2,
                y: (p[1] + q[1]) / 2,
                value: index,
            });
        };
        let edgeIndex = 0;
        for (const a of [-1, 1]) {
            for (const b of [-1, 1]) {
                edge(edgeIndex++, [-1, a, b], [1, a, b]);
                edge(edgeIndex++, [a, -1, b], [a, 1, b]);
                edge(edgeIndex++, [a, b, -1], [a, b, 1]);
            }
        }
        // the axes' ticks on the floor's and a side's edges nearest the eye
        const [ex, , ez] = camera.eye;
        const nearZ = ez >= 0 ? 1 : -1;
        const nearX = ex >= 0 ? 1 : -1;
        const axisTicks = (
            kind: string,
            [d0, d1]: Range,
            place: (t: number) => [number, number, number],
        ) => {
            linearTicks(d0, d1, tickCount).forEach((tick, index) => {
                const t = ((tick - d0) / (d1 - d0)) * 2 - 1;
                const at = corner(...place(t));
                if (!at) return;
                guides.push({
                    kind,
                    index,
                    shape: { type: "circle", cx: at[0], cy: at[1], r: 2 },
                    x: at[0],
                    y: at[1],
                    value: tick,
                });
            });
        };
        axisTicks("tick-x", domains.x, (t) => [t, -1, nearZ]);
        axisTicks("tick-z", domains.z, (t) => [nearX, -1, t]);
        axisTicks("tick-y", domains.y, (t) => [-nearX, t, nearZ]);

        let count = 0;
        for (const run of runs) count += run.length;
        return {
            buffers: Object.freeze({
                runs: Object.freeze(runs),
                seriesIds: Object.freeze(seriesIds),
                parts: Object.freeze([]),
                count,
            }),
            guides,
            frame: {
                ...plot,
                cx: plot.x + plot.width / 2,
                cy: plot.y + plot.height / 2,
                radius: Math.min(plot.width, plot.height) / 2,
                innerRadius: 0,
            },
            slop: 3,
        };
    }

    const layout: SceneChartLayout = {
        family: "3d",
        commands,
        scene: () => last,
        projected: () => projectedPoints,
        buffers,
        // a camera step places the points again (lazily: projected only when read)
        layoutKey: (input) => [input.state.camera],
        transform(input) {
            // the painter's scene follows every step; the marks' buffers do not project
            sceneOf(input);
            return identityTransform();
        },
        keymap: sceneKeymap,
        key(context) {
            const { action, focused } = context;
            switch (action) {
                case "orbit-left":
                case "orbit-right":
                    context.run("camera.orbit", {
                        yaw: action === "orbit-right" ? KEY_TURN : -KEY_TURN,
                    });
                    return null;
                case "orbit-up":
                case "orbit-down":
                    context.run("camera.orbit", {
                        pitch: action === "orbit-up" ? KEY_TURN : -KEY_TURN,
                    });
                    return null;
                case "zoom-in":
                case "zoom-out":
                    context.run("camera.zoom", {
                        factor: action === "zoom-in" ? KEY_ZOOM : 1 / KEY_ZOOM,
                    });
                    return null;
                case "reset-view":
                    context.run("camera.reset", {});
                    return null;
                default:
                    return navigateGroups(groups, action, focused);
            }
        },
        announce(event): AnnouncedChange | null | undefined {
            const { before, after } = event;
            if (
                event.transient ||
                event.meta.source !== KEYBOARD_META.source ||
                before.camera === after.camera ||
                before.focusedPoint !== after.focusedPoint
            )
                return undefined;
            const camera = cameraOf(after, home);
            return {
                kind: "camera",
                yaw: camera.yaw,
                pitch: camera.pitch,
                distance: camera.distance,
            };
        },
        wheel(context, _x, _y, delta) {
            context.run(
                "camera.zoom",
                { factor: Math.exp(delta * WHEEL_SPEED) },
                { transient: true },
            );
            return true;
        },
        wheelEnd(context) {
            const camera = context.input.state.camera;
            if (camera) context.run("camera.set", camera);
        },
        press(context, x, y) {
            const start = cameraOf(context.input.state, home);
            const turn = (toX: number, toY: number, transient: boolean) =>
                context.run(
                    "camera.set",
                    {
                        ...start,
                        yaw: start.yaw - (toX - x) * DRAG_TURN,
                        pitch: start.pitch + (toY - y) * DRAG_TURN,
                    },
                    transient ? { transient: true } : undefined,
                );
            return {
                move: (toX, toY) => turn(toX, toY, true),
                end: (toX, toY) => turn(toX, toY, false),
            };
        },
        activate(context) {
            context.run("camera.reset", {});
            return true;
        },
    };
    return Object.freeze(layout);
}
