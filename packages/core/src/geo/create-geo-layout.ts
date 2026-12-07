// The geographic family (Q8): a choropleth (`region` series: index i is the app's feature i, y its
// value), points and bubbles over a map (`geo-point` series: x longitude, y latitude, optional
// fields `size` and `value`), on a flat map or a globe. The app gives the GeoJSON; the layout
// projects it, cuts it (antimeridian or hemisphere), simplifies it per zoom level and fits it in
// the plot without stretching it.
//
// A flat map zooms and pans through the viewport commands on two axes over the projection's
// plane (`x`, `y` by default; their extent is the features' bounds), so undo and the URL work as
// on a cartesian chart. A globe turns, zooms and resets through the camera (`camera.*`): its yaw
// and pitch are the view's centre longitude and latitude, its distance the half-width shown (1:
// the whole globe). Hover finds a point under the pointer in the marks' grid, else the region
// through the point-in-polygon index on the true geometry (not the simplified outlines).
//
// Keyboard: the arrows go to the nearest region (or point) in a compass direction (maps do not
// mirror in a right-to-left page); PageDown and PageUp follow the app's order (its names' order),
// Home and End its ends; `]` and `[` change series; Shift and an arrow pans (a globe: turns);
// + and - zoom, 0 resets the view. A region focused off the view brings the view to it.
import { cameraOf, createCameraCommands } from "../camera/camera-commands.ts";
import type { CommandResult } from "../commands/command-types.ts";
import {
    affineTransform,
    type ViewTransform,
} from "../coord/view-transform.ts";
import type { ChartData } from "../data/create-chart-data.ts";
import type { AnnouncedChange } from "../keyboard/announcement.ts";
import { KEYBOARD_META } from "../keyboard/announcement.ts";
import type { KeyAction, KeymapEntry } from "../keyboard/keymap.ts";
import { navigateGroups } from "../keyboard/navigate-groups.ts";
import type {
    BufferLayout,
    ChartLayout,
    LayoutGestureContext,
    LayoutInput,
} from "../marks/chart-layout.ts";
import { isBufferView } from "../marks/create-buffer-view.ts";
import { createMarkBuffersBuilder } from "../marks/create-mark-buffers-builder.ts";
import type { LayoutView } from "../marks/layout-view.ts";
import type { Guide, LayoutFrame } from "../marks/mark.ts";
import {
    type CircleRun,
    columnAt,
    indexAt,
    type MarkBuffers,
    type MarkRun,
} from "../marks/mark-buffers.ts";
import type { Camera, ChartState, PointRef } from "../model/chart-types.ts";
import type { RunOptions } from "../model/create-chart-model.ts";
import {
    createSequentialScale,
    type SequentialScale,
} from "../scale/create-sequential-scale.ts";
import type { Range } from "../scale/range.ts";
import { createGeoIndex, type GeoIndex } from "./create-geo-index.ts";
import {
    createProjection,
    type Projection,
    type ProjectionKind,
} from "./create-projection.ts";
import type { GeoFeature } from "./geo-json.ts";
import { createGeoPlane, featureAnchors, type GeoPlane } from "./geo-plane.ts";

export interface GeoLayoutOptions {
    /** the regions' geometry: a `region` series' point i is feature i */
    readonly features: readonly GeoFeature[];
    /** default `"equal-earth"`; `"orthographic"` is a globe */
    readonly projection?: ProjectionKind;
    /** the view's centre, `[longitude, latitude]` degrees (a globe's home view) */
    readonly rotate?: readonly [number, number];
    /** a flat map's viewport axes over the projection's plane (default `"x"` and `"y"`) */
    readonly xAxisId?: string;
    readonly yAxisId?: string;
    /** the regions' keyboard order (feature indexes, the app's name order); default index order */
    readonly order?: readonly number[];
    /** the colour scale's domain (default the regions' values), tones and curve */
    readonly domain?: readonly [number, number];
    readonly steps?: number;
    readonly curve?: "linear" | "sqrt" | "log";
    /** a point's radius, pixels (default 2.5); a bubble's largest (field `size`, default 18) */
    readonly pointRadius?: number;
    readonly maxRadius?: number;
    /** pixels kept around the map (default 4) */
    readonly margin?: number;
    /** the outlines' simplification, pixels (default 0.5) */
    readonly tolerance?: number;
    /** the graticule's step, degrees (default 30; 0: none) */
    readonly graticule?: number;
}

/** The map's layout, with what an app reads of its geometry. */
export interface GeoChartLayout extends ChartLayout {
    /** the projection the last view drew with (a globe's turns with its camera) */
    projection(): Projection;
    /** the point-in-polygon index over the features */
    readonly index: GeoIndex;
    /** the position (degrees) under a pixel of the last view, or null off the map */
    invert(x: number, y: number): [number, number] | null;
}

const RAD = Math.PI / 180;
const WHEEL_SPEED = 0.0015;
const KEY_ZOOM = 0.8;
const KEY_PAN = 0.1;
/** how far a key turns a globe, radians */
const KEY_TURN = 10 * RAD;

const GEO_KEYMAP: readonly KeymapEntry[] = Object.freeze(
    (
        [
            { key: "ArrowRight", shift: false, action: "go-east" },
            { key: "ArrowLeft", shift: false, action: "go-west" },
            { key: "ArrowUp", shift: false, action: "go-north" },
            { key: "ArrowDown", shift: false, action: "go-south" },
            { key: "ArrowRight", shift: true, action: "pan-forward" },
            { key: "ArrowLeft", shift: true, action: "pan-back" },
            { key: "ArrowUp", shift: true, action: "pan-up" },
            { key: "ArrowDown", shift: true, action: "pan-down" },
            { key: "PageDown", action: "next-point" },
            { key: "PageUp", action: "previous-point" },
            { key: "Home", action: "first-point" },
            { key: "End", action: "last-point" },
            { key: "]", action: "next-series" },
            { key: "[", action: "previous-series" },
            { key: "+", action: "zoom-in" },
            { key: "=", action: "zoom-in" },
            { key: "-", action: "zoom-out" },
            { key: "_", action: "zoom-out" },
            { key: "0", action: "reset-view" },
            { key: "Enter", shift: false, action: "select" },
            { key: " ", shift: false, action: "select" },
            { key: "Enter", shift: true, action: "add-to-selection" },
            { key: " ", shift: true, action: "add-to-selection" },
            { key: "Escape", action: "clear" },
        ] as const
    ).map((entry) => Object.freeze({ ...entry }) as KeymapEntry),
);

const COMPASS: Partial<Record<KeyAction, readonly [number, number]>> = {
    "go-east": [1, 0],
    "go-west": [-1, 0],
    "go-north": [0, -1],
    "go-south": [0, 1],
};

/** How the last view fitted the plane in the plot. */
interface Fit {
    readonly projection: Projection;
    readonly scale: number;
    /** the plane point at the plot's centre */
    readonly mx: number;
    readonly my: number;
    readonly cx: number;
    readonly cy: number;
    readonly plot: { x: number; y: number; width: number; height: number };
    /** the regions series drawn, and the drawn marks' groups (regions in order, then points) */
    readonly regionId: string | undefined;
    readonly groups: readonly (readonly PointRef[])[];
}

/** Creates the geographic family's layout. */

/** the runs a map's index files: its points (the regions answer through the geo index) */
const circlesOnly = (run: MarkRun) => run.kind === "circle";

/** whether two lists hold the same items, in order */
const sameItems = <T>(a: readonly T[], b: readonly T[]) =>
    a.length === b.length && a.every((item, i) => item === b[i]);

export function createGeoLayout(options: GeoLayoutOptions): GeoChartLayout {
    const { features } = options;
    const kind = options.projection ?? "equal-earth";
    const globe = kind === "orthographic";
    const xAxisId = options.xAxisId ?? "x";
    const yAxisId = options.yAxisId ?? "y";
    const margin = options.margin ?? 4;
    const tolerance = options.tolerance ?? 0.5;
    const graticuleStep = options.graticule ?? 30;
    const pointRadius = options.pointRadius ?? 2.5;
    const maxRadius = options.maxRadius ?? 18;
    const rotate = options.rotate ?? [0, 0];
    const home: Camera = Object.freeze({
        yaw: rotate[0] * RAD,
        pitch: rotate[1] * RAD,
        distance: 1,
        target: Object.freeze([0, 0, 0]) as unknown as Camera["target"],
    });
    const commands = globe
        ? createCameraCommands(home, { minDistance: 0.05, maxDistance: 1.25 })
        : [];
    // the point-in-polygon index, built at the first lookup (a hover), not with the first frame
    let built: GeoIndex | undefined;
    const index: GeoIndex = {
        find(longitude, latitude) {
            built ??= createGeoIndex(features);
            return built.find(longitude, latitude);
        },
        tested: () => built?.tested() ?? 0,
    };
    const anchors = featureAnchors(features);
    const order =
        options.order ?? features.map((_feature, featureIndex) => featureIndex);

    const flatProjection = globe
        ? undefined
        : createProjection(kind, { rotate });
    let flatPlane: GeoPlane | undefined;
    let globePlane: { key: string; plane: GeoPlane } | undefined;
    const planeOf = (camera: Camera | undefined): GeoPlane => {
        if (!globe) {
            flatPlane ??= createGeoPlane(
                features,
                flatProjection as Projection,
                graticuleStep,
            );
            return flatPlane;
        }
        const turn = camera ?? home;
        const key = `${turn.yaw},${turn.pitch}`;
        if (globePlane?.key !== key) {
            const projection = createProjection(kind, {
                rotate: [turn.yaw / RAD, turn.pitch / RAD],
            });
            globePlane = {
                key,
                plane: createGeoPlane(features, projection, graticuleStep),
            };
        }
        return globePlane.plane;
    };

    // the plane positions of each point series, by its stored revision (a flat map's never move)
    const pointCache = new Map<
        string,
        { revision: number; xy: Float64Array }
    >();
    const planePoints = (
        seriesId: string,
        data: ChartData,
        projection: Projection,
    ): Float64Array | undefined => {
        const stored = data.get(seriesId);
        if (!stored) return undefined;
        const cached = pointCache.get(seriesId);
        if (!globe && cached && cached.revision === stored.revision)
            return cached.xy;
        const xy = new Float64Array(stored.length * 2);
        for (let i = 0; i < stored.length; i++) {
            const projected = projection.project(
                stored.x[i] as number,
                stored.y[i] as number,
            );
            xy[2 * i] = projected ? projected[0] : Number.NaN;
            xy[2 * i + 1] = projected ? projected[1] : Number.NaN;
        }
        if (!globe) pointCache.set(seriesId, { revision: stored.revision, xy });
        return xy;
    };

    let fit: Fit | undefined;

    const toneScale = (
        seriesId: string | undefined,
        data: ChartData,
    ): SequentialScale | undefined => {
        let domain = options.domain;
        if (!domain && seriesId) {
            const extent = data.get(seriesId)?.extent?.y;
            if (extent) domain = extent;
        }
        if (!domain) return undefined;
        return createSequentialScale({
            domain,
            ...(options.steps !== undefined ? { steps: options.steps } : {}),
            ...(options.curve !== undefined ? { curve: options.curve } : {}),
        });
    };

    /**
     * How the plane fits in the plot now: a flat map's axes, a globe's camera distance. A zoom or
     * a pan changes only this fit, the view transform of the plane (Epic H, #43: the ECharts roam
     * idea); the projection ran once per data (a flat map) or per turn (a globe).
     */
    function fitOf(input: LayoutInput): Fit {
        const { state, plot } = input;
        const camera = globe ? cameraOf(state, home) : undefined;
        const plane = planeOf(camera);
        let box: readonly [number, number, number, number];
        if (camera) {
            const d = camera.distance;
            box = [-d, -d, d, d];
        } else {
            box = boxOf(input) ?? plane.extent;
        }
        const width = Math.max(1, plot.width - 2 * margin);
        const height = Math.max(1, plot.height - 2 * margin);
        const scale = Math.min(
            width / Math.max(1e-12, box[2] - box[0]),
            height / Math.max(1e-12, box[3] - box[1]),
        );
        const regionSeries = state.series.find(
            (entry) => !entry.hidden && entry.kind === "region",
        );
        return {
            projection: plane.projection,
            scale,
            mx: (box[0] + box[2]) / 2,
            my: (box[1] + box[3]) / 2,
            cx: plot.x + plot.width / 2,
            cy: plot.y + plot.height / 2,
            plot,
            regionId: regionSeries?.id,
            groups: fit?.groups ?? [],
        };
    }

    /** the simplification level of a fit: one per power of two of its scale */
    const levelOf = (at: Fit) => Math.round(Math.log2(at.scale));

    /** a point series' run on the plane, kept while its data and the projection hold */
    const pointRuns = new Map<
        string,
        {
            revision: number;
            projection: Projection;
            run: CircleRun;
            refs: PointRef[];
        }
    >();
    const pointRunOf = (
        seriesId: string,
        series: number,
        data: ChartData,
        projection: Projection,
    ) => {
        const points = data.get(seriesId);
        if (!points) return undefined;
        const cached = pointRuns.get(seriesId);
        if (
            cached &&
            cached.revision === points.revision &&
            cached.projection === projection &&
            columnAt(cached.run.series, 0) === series
        )
            return cached;
        const xy = planePoints(seriesId, data, projection);
        if (!xy) return undefined;
        const sizes = points.fields?.size;
        const values = points.fields?.value;
        let largest = 0;
        if (sizes) for (const size of sizes) if (size > largest) largest = size;
        let valid = 0;
        for (let i = 0; i < points.length; i++)
            if (!Number.isNaN(xy[2 * i] as number)) valid += 1;
        const cx = new Float64Array(valid);
        const cy = new Float64Array(valid);
        const index = new Float64Array(valid);
        const value = new Float64Array(valid);
        const radius = sizes ? new Float64Array(valid) : undefined;
        const refs: PointRef[] = [];
        let at = 0;
        for (let i = 0; i < points.length; i++) {
            const px = xy[2 * i] as number;
            if (Number.isNaN(px)) continue;
            cx[at] = px;
            cy[at] = xy[2 * i + 1] as number;
            index[at] = i;
            const size = sizes?.[i];
            value[at] = values?.[i] ?? size ?? Number.NaN;
            if (radius)
                radius[at] =
                    size !== undefined && largest > 0
                        ? Math.max(
                              1,
                              maxRadius *
                                  Math.sqrt(Math.max(0, size) / largest),
                          )
                        : pointRadius;
            refs.push({ seriesId, index: i });
            at += 1;
        }
        const run: CircleRun = Object.freeze({
            kind: "circle",
            length: valid,
            series,
            index: valid === points.length ? 0 : index,
            anchorX: cx,
            anchorY: cy,
            value,
            part: 0,
            cx,
            cy,
            r: radius ?? pointRadius,
        });
        const entry = { revision: points.revision, projection, run, refs };
        pointRuns.set(seriesId, entry);
        return entry;
    };

    /**
     * The map's marks as buffers on the projection's plane (Epic H, #43): the regions simplified
     * to the fit's level (laid out again only when the level changes, or a globe turns), the
     * points as one circle run per series (projected once per data), the sphere, graticule and
     * land as guides on the plane too. The plane's y grows north: the transform flips it.
     */
    let lastBuffers: MarkBuffers | undefined;
    function buffers(input: LayoutInput): BufferLayout {
        const { state, data, plot } = input;
        const current = fitOf(input);
        const camera = globe ? cameraOf(state, home) : undefined;
        const plane = planeOf(camera);
        const { projection } = plane;
        const visible = state.series.filter((entry) => !entry.hidden);
        const regionSeries = visible.find((entry) => entry.kind === "region");
        const pointSeries = visible.filter(
            (entry) => entry.kind === "geo-point",
        );
        const builder = createMarkBuffersBuilder();
        const guides: Guide[] = [];
        guides.push(
            Object.freeze({
                kind: "sphere",
                index: 0,
                shape: Object.freeze({
                    type: "polygon" as const,
                    rings: [plane.outline],
                }),
                x: current.mx,
                y: current.my,
                value: 0,
            }),
        );
        plane.graticule.forEach((line, lineIndex) => {
            guides.push(
                Object.freeze({
                    kind: "graticule",
                    index: lineIndex,
                    shape: Object.freeze({
                        type: "polyline" as const,
                        points: line,
                        width: 1,
                    }),
                    x: Number.NaN,
                    y: Number.NaN,
                    value: lineIndex,
                }),
            );
        });

        // regions: simplified to the level's tolerance (every one: the painters cull)
        const level = levelOf(current);
        const rings = plane.simplified(level, tolerance / 2 ** level);
        const stored = regionSeries ? data.get(regionSeries.id) : undefined;
        const tones = toneScale(regionSeries?.id, data);
        features.forEach((_feature, featureIndex) => {
            const featureRings = rings[featureIndex] ?? [];
            if (featureRings.length === 0) return;
            const anchor = projection.project(
                anchors[2 * featureIndex] as number,
                anchors[2 * featureIndex + 1] as number,
            );
            const ax = anchor ? anchor[0] : (featureRings[0]?.[0] as number);
            const ay = anchor ? anchor[1] : (featureRings[0]?.[1] as number);
            if (stored && regionSeries && featureIndex < stored.length) {
                const value = stored.y[featureIndex] as number;
                const tone = tones?.tone(value);
                builder
                    .mark(
                        regionSeries.id,
                        featureIndex,
                        ax,
                        ay,
                        value,
                        tone !== undefined && !Number.isNaN(tone)
                            ? { tone }
                            : undefined,
                    )
                    .polygon(featureRings);
            } else {
                guides.push(
                    Object.freeze({
                        kind: "land",
                        index: featureIndex,
                        shape: Object.freeze({
                            type: "polygon" as const,
                            rings: featureRings,
                        }),
                        x: ax,
                        y: ay,
                        value: featureIndex,
                    }),
                );
            }
        });
        const regionBuffers = builder.finish();

        // points and bubbles over the regions, one run per series
        const groups: PointRef[][] = [];
        if (regionSeries) {
            groups.push(
                // every region with a value: the order reaches the ones off the view
                order
                    .filter(
                        (featureIndex) => featureIndex < (stored?.length ?? 0),
                    )
                    .map((featureIndex) => ({
                        seriesId: regionSeries.id,
                        index: featureIndex,
                    })),
            );
        }
        const seriesIds = [...regionBuffers.seriesIds];
        const runs: MarkRun[] = [...regionBuffers.runs];
        let count = regionBuffers.count;
        for (const series of pointSeries) {
            const entry = pointRunOf(
                series.id,
                seriesIds.length,
                data,
                projection,
            );
            if (!entry) continue;
            seriesIds.push(series.id);
            runs.push(entry.run);
            count += entry.run.length;
            groups.push(entry.refs);
        }
        fit = { ...current, groups };

        const frame: LayoutFrame = Object.freeze({
            ...plot,
            cx: current.cx,
            cy: current.cy,
            radius: globe
                ? current.scale
                : Math.min(plot.width, plot.height) / 2,
            innerRadius: 0,
        });
        const regionId = regionSeries?.id;
        // the same runs (points alone, a level change): the same buffers, so the painters step
        // them and the view keeps its index (only the land, a guide, follows the level)
        const same =
            lastBuffers !== undefined &&
            sameItems(lastBuffers.runs, runs) &&
            sameItems(lastBuffers.seriesIds, seriesIds) &&
            sameItems(lastBuffers.parts, regionBuffers.parts);
        if (!same) {
            lastBuffers = Object.freeze({
                runs: Object.freeze(runs),
                seriesIds: Object.freeze(seriesIds),
                parts: regionBuffers.parts,
                count,
            });
        }
        return {
            buffers: lastBuffers as MarkBuffers,
            guides,
            frame,
            slop: 2,
            // a plane map's layouts share its plane (a level change); a globe's turn is a new one
            space: plane,
            // the marks listed are those in view, as before the pipeline (the painters draw all)
            cull: true,
            // regions answer through the point-in-polygon index on the true geometry
            hittable: circlesOnly,
            ...(regionId
                ? {
                      hitFallback: (
                          x: number,
                          y: number,
                          transform: ViewTransform,
                      ) => {
                          const position = projection.invert(
                              transform.x.invert(x),
                              transform.y.invert(y),
                          );
                          if (!position) return null;
                          const featureIndex = index.find(
                              position[0],
                              position[1],
                          );
                          return featureIndex >= 0
                              ? { seriesId: regionId, index: featureIndex }
                              : null;
                      },
                  }
                : {}),
        };
    }

    const invertWith = (at: Fit, x: number, y: number) =>
        at.projection.invert(
            at.mx + (x - at.cx) / at.scale,
            at.my - (y - at.cy) / at.scale,
        );

    type Run = (
        command: string,
        payload: unknown,
        options?: RunOptions,
    ) => CommandResult;

    /** a flat map's viewport over the plane, both axes in one step */
    const setBox = (
        run: Run,
        box: readonly [number, number, number, number],
        transient: boolean,
    ) =>
        run(
            "batch",
            {
                commands: [
                    {
                        command: "viewport.zoom",
                        payload: { axisId: xAxisId, domain: [box[0], box[2]] },
                    },
                    {
                        command: "viewport.zoom",
                        payload: { axisId: yAxisId, domain: [box[1], box[3]] },
                    },
                ],
            },
            transient ? { transient: true } : undefined,
        );

    const boxOf = (
        input: LayoutInput,
    ): [number, number, number, number] | undefined => {
        const xAxis = input.axisBy[xAxisId];
        const yAxis = input.axisBy[yAxisId];
        return xAxis && yAxis
            ? [
                  xAxis.domain[0],
                  yAxis.domain[0],
                  xAxis.domain[1],
                  yAxis.domain[1],
              ]
            : undefined;
    };

    const zoomBox = (
        box: readonly [number, number, number, number],
        factor: number,
        ax: number,
        ay: number,
    ): [number, number, number, number] => [
        ax + (box[0] - ax) * factor,
        ay + (box[1] - ay) * factor,
        ax + (box[2] - ax) * factor,
        ay + (box[3] - ay) * factor,
    ];

    const extentAxis = (axisId: string): Range | undefined => {
        if (globe) return undefined;
        const { extent } = planeOf(undefined);
        if (axisId === xAxisId) return [extent[0], extent[2]];
        if (axisId === yAxisId) return [extent[1], extent[3]];
        return undefined;
    };

    /** the view brought to a region the keyboard focused off it */
    const bringIntoView = (
        point: PointRef,
        input: LayoutInput,
        run: Run,
        drawn: boolean,
    ) => {
        if (!fit || point.seriesId !== fit.regionId) return;
        const longitude = anchors[2 * point.index] as number;
        const latitude = anchors[2 * point.index + 1] as number;
        if (!Number.isFinite(longitude)) return;
        if (globe) {
            const camera = cameraOf(input.state, home);
            const projected = fit.projection.project(longitude, latitude);
            if (
                drawn &&
                projected &&
                Math.hypot(projected[0], projected[1]) < 0.7
            )
                return;
            run("camera.set", {
                ...camera,
                yaw: longitude * RAD,
                pitch: latitude * RAD,
            });
            return;
        }
        const box = boxOf(input);
        const projected = fit.projection.project(longitude, latitude);
        if (!box || !projected) return;
        const [px, py] = projected;
        const inside =
            px >= box[0] && px <= box[2] && py >= box[1] && py <= box[3];
        if (inside && drawn) return;
        const dx = px - (box[0] + box[2]) / 2;
        const dy = py - (box[1] + box[3]) / 2;
        setBox(
            run,
            [box[0] + dx, box[1] + dy, box[2] + dx, box[3] + dy],
            false,
        );
    };

    /** the nearest mark of the focused series in a compass direction, read from the buffers */
    const nearest = (
        view: LayoutView,
        focused: PointRef,
        direction: readonly [number, number],
    ): PointRef | null => {
        const from = view.markOf(focused);
        if (!from) return null;
        let best: PointRef | null = null;
        let bestScore = Number.POSITIVE_INFINITY;
        const consider = (index: number, x: number, y: number) => {
            if (index === focused.index) return;
            const dx = x - from.x;
            const dy = y - from.y;
            const along = dx * direction[0] + dy * direction[1];
            if (along <= 0) return;
            const across = Math.abs(dx * direction[1] - dy * direction[0]);
            // within the direction's quarter, the closest, the ones off its line weigh more
            if (across > along * 1.5) return;
            const score = along + 2 * across;
            if (score < bestScore) {
                bestScore = score;
                best = { seriesId: focused.seriesId, index };
            }
        };
        if (isBufferView(view)) {
            const { buffers, transform } = view;
            const series = buffers.seriesIds.indexOf(focused.seriesId);
            for (const run of buffers.runs) {
                for (let i = 0; i < run.length; i++) {
                    if (columnAt(run.series, i) !== series) continue;
                    consider(
                        indexAt(run, i),
                        transform.x.map(columnAt(run.anchorX, i)),
                        transform.y.map(columnAt(run.anchorY, i)),
                    );
                }
            }
            return best;
        }
        for (const mark of view.marks) {
            if (mark.seriesId === focused.seriesId)
                consider(mark.index, mark.x, mark.y);
        }
        return best;
    };

    const layout: GeoChartLayout = {
        family: "geo",
        commands,
        index,
        projection: () => fit?.projection ?? planeOf(undefined).projection,
        invert: (x, y) => (fit ? invertWith(fit, x, y) : null),
        buffers,
        // the simplification level, and a globe's turn (its projection)
        layoutKey(input) {
            const current = fitOf(input);
            const camera = globe ? cameraOf(input.state, home) : undefined;
            return camera
                ? [levelOf(current), camera.yaw, camera.pitch]
                : [levelOf(current)];
        },
        transform(input) {
            const current = fitOf(input);
            // the latest fit for the gestures and the keyboard (its groups from the last layout)
            fit = current;
            return affineTransform(
                current.scale,
                current.cx - current.mx * current.scale,
                -current.scale,
                current.cy + current.my * current.scale,
            );
        },
        keymap: () => GEO_KEYMAP,
        extent: (axisId) => extentAxis(axisId),
        key(context) {
            const { action, focused, view: current, input } = context;
            const run: Run = (command, payload) =>
                context.run(command, payload);
            const compass = COMPASS[action];
            if (compass) {
                if (!focused)
                    return navigateGroups(
                        fit?.groups ?? [],
                        "first-point",
                        null,
                    );
                return nearest(current, focused, compass);
            }
            switch (action) {
                case "zoom-in":
                case "zoom-out": {
                    const factor =
                        action === "zoom-in" ? KEY_ZOOM : 1 / KEY_ZOOM;
                    if (globe) {
                        run("camera.zoom", { factor });
                        return null;
                    }
                    const box = boxOf(input);
                    if (!box || !fit) return null;
                    const mark = focused ? current.markOf(focused) : undefined;
                    const around = mark
                        ? invertPlane(fit, mark.x, mark.y)
                        : undefined;
                    const [ax, ay] = around ?? [
                        (box[0] + box[2]) / 2,
                        (box[1] + box[3]) / 2,
                    ];
                    const next = zoomBox(box, factor, ax, ay);
                    const extent = planeOf(undefined).extent;
                    if (next[2] - next[0] >= extent[2] - extent[0])
                        run("viewport.reset", {});
                    else setBox(run, next, false);
                    return null;
                }
                case "pan-forward":
                case "pan-back":
                case "pan-up":
                case "pan-down": {
                    const sign =
                        action === "pan-forward" || action === "pan-up"
                            ? 1
                            : -1;
                    const horizontal =
                        action === "pan-forward" || action === "pan-back";
                    if (globe) {
                        run(
                            "camera.orbit",
                            horizontal
                                ? { yaw: sign * KEY_TURN }
                                : { pitch: sign * KEY_TURN },
                        );
                        return null;
                    }
                    const box = boxOf(input);
                    if (!box) return null;
                    const dx = horizontal
                        ? sign * (box[2] - box[0]) * KEY_PAN
                        : 0;
                    const dy = horizontal
                        ? 0
                        : sign * (box[3] - box[1]) * KEY_PAN;
                    setBox(
                        run,
                        [box[0] + dx, box[1] + dy, box[2] + dx, box[3] + dy],
                        false,
                    );
                    return null;
                }
                case "reset-view":
                    run(globe ? "camera.reset" : "viewport.reset", {});
                    return null;
                default:
                    break;
            }
            const target = navigateGroups(fit?.groups ?? [], action, focused);
            if (target) {
                // the app's order reaches regions the view leaves out: bring the view to them
                bringIntoView(
                    target,
                    input,
                    run,
                    current.markOf(target) !== undefined,
                );
            }
            return target;
        },
        announce(event, data): AnnouncedChange | null | undefined {
            if (event.transient) return undefined;
            const { before, after } = event;
            const point = after.focusedPoint;
            if (
                point &&
                point !== before.focusedPoint &&
                fit?.regionId === point.seriesId
            ) {
                const stored = data.get(point.seriesId);
                const rank = order.indexOf(point.index);
                if (!stored || point.index >= stored.length) return undefined;
                return {
                    kind: "focus",
                    seriesId: point.seriesId,
                    index: point.index,
                    x: stored.x[point.index] as number,
                    y: stored.y[point.index] as number,
                    position: rank + 1,
                    count: order.length,
                    selected: after.selection.some(
                        (entry) =>
                            entry.seriesId === point.seriesId &&
                            entry.index === point.index,
                    ),
                };
            }
            if (
                globe &&
                event.meta.source === KEYBOARD_META.source &&
                before.camera !== after.camera &&
                point === before.focusedPoint
            ) {
                const camera = cameraOf(after, home);
                return {
                    kind: "camera",
                    yaw: camera.yaw,
                    pitch: camera.pitch,
                    distance: camera.distance,
                };
            }
            return undefined;
        },
        wheel(context, x, y, delta) {
            const factor = Math.exp(delta * WHEEL_SPEED);
            if (globe) {
                context.run("camera.zoom", { factor }, { transient: true });
                return true;
            }
            const box = boxOf(context.input);
            if (!box || !fit) return true;
            const around = invertPlane(fit, x, y);
            const next = zoomBox(box, factor, around[0], around[1]);
            const extent = planeOf(undefined).extent;
            if (next[2] - next[0] >= extent[2] - extent[0]) {
                context.run("viewport.reset", {}, { transient: true });
            } else setBox(context.run, next, true);
            return true;
        },
        wheelEnd(context) {
            commitView(context);
        },
        press(context, x, y) {
            const startState = context.input.state;
            const startBox = boxOf(context.input);
            const startFit = fit;
            if (!startFit) return null;
            const startCamera = cameraOf(startState, home);
            const step = (to: { x: number; y: number }, transient: boolean) => {
                const dx = (to.x - x) / startFit.scale;
                const dy = (to.y - y) / startFit.scale;
                if (globe) {
                    context.run(
                        "camera.set",
                        {
                            ...startCamera,
                            yaw: startCamera.yaw - dx,
                            pitch: startCamera.pitch + dy,
                        },
                        transient ? { transient: true } : undefined,
                    );
                    return;
                }
                if (!startBox) return;
                setBox(
                    context.run,
                    [
                        startBox[0] - dx,
                        startBox[1] + dy,
                        startBox[2] - dx,
                        startBox[3] + dy,
                    ],
                    transient,
                );
            };
            return {
                move: (toX, toY) => step({ x: toX, y: toY }, true),
                end: (toX, toY) => step({ x: toX, y: toY }, false),
            };
        },
        activate(context) {
            context.run(globe ? "camera.reset" : "viewport.reset", {});
            return true;
        },
    };

    /** a gesture's end: the view it ended on, as one finished commit */
    function commitView(context: LayoutGestureContext) {
        const state: ChartState = context.input.state;
        if (globe) {
            if (state.camera) context.run("camera.set", state.camera);
            return;
        }
        const box = boxOf(context.input);
        if (box && (state.viewport[xAxisId] || state.viewport[yAxisId])) {
            setBox(context.run, box, false);
        } else context.run("viewport.reset", {});
    }

    return Object.freeze(layout);
}

/** The plane point under a pixel of a fit (no projection: a flat map's own units). */
function invertPlane(at: Fit, x: number, y: number): [number, number] {
    return [at.mx + (x - at.cx) / at.scale, at.my - (y - at.cy) / at.scale];
}
