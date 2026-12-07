// Epic H: every family on the render pipeline. A layout hands buffers and a transform, never a
// view, and a viewport or camera step within a level is a transform: no layout, no projection,
// and the force simulation steps off the main thread when given a worker.
import { describe, expect, it } from "vitest";
import { createChartData } from "../../src/data/create-chart-data.ts";
import type { SeriesData } from "../../src/data/series-data.ts";
import { createChartEngine } from "../../src/engine/chart-engine.ts";
import { createGeoLayout } from "../../src/geo/create-geo-layout.ts";
import type { GeoFeature, GeoPosition } from "../../src/geo/geo-json.ts";
import { createGraphLayout } from "../../src/layout/force/create-graph-layout.ts";
import { graphData } from "../../src/layout/graph/graph-data.ts";
import { createHierarchyLayout } from "../../src/layout/hierarchy/create-hierarchy-layout.ts";
import { createSankeyLayout } from "../../src/layout/sankey/create-sankey-layout.ts";
import type { ChartLayout } from "../../src/marks/chart-layout.ts";
import type { ChartDocument } from "../../src/model/chart-types.ts";
import { createChartModel } from "../../src/model/create-chart-model.ts";
import { createPolarLayout } from "../../src/polar/create-polar-layout.ts";
import { createStatsLayout } from "../../src/stats/create-stats-layout.ts";
import { createSceneLayout } from "../../src/webgl/scene/create-scene-layout.ts";
import { forceWorkerSimulation } from "../../src/worker/force-worker-simulation.ts";
import { serveForceSimulation } from "../../src/worker/serve-force-simulation.ts";
import type { WorkerPort } from "../../src/worker/worker-protocol.ts";
import { createFakeHost, fakeElement, input } from "../fixtures/fake-host.ts";
import { drag } from "../fixtures/shapes-chart.ts";

function chart(
    layout: ChartLayout,
    document: ChartDocument,
    series: Record<string, SeriesData & { sorted?: boolean }>,
) {
    const data = createChartData();
    for (const [id, values] of Object.entries(series)) {
        data.set(id, values, { sorted: values.sorted ?? true });
    }
    const model = createChartModel(document, {
        commands: layout.commands,
        extentOf: (axisId, state) => layout.extent?.(axisId, state, data),
    });
    const fake = createFakeHost();
    const engine = createChartEngine({ model, data, host: fake.host, layout });
    const element = fakeElement();
    engine.adapter.attach(element);
    const runs = () => engine.get("view-stats").layoutRuns;
    return { engine, model, fake, element, runs };
}

const AXES: ChartDocument["axes"] = [
    { id: "x", dimension: "x", scale: "linear" },
    { id: "y", dimension: "y", scale: "linear" },
];

describe("every family on the render pipeline", () => {
    it("every family's layout returns buffers and has no view", () => {
        const layouts: ChartLayout[] = [
            createStatsLayout(),
            createPolarLayout(),
            createHierarchyLayout(),
            createSankeyLayout(),
            createGraphLayout(),
            createGeoLayout({ features: [], projection: "equirectangular" }),
            createSceneLayout(),
        ];
        for (const layout of layouts) {
            expect(typeof layout.buffers, layout.family).toBe("function");
            expect("view" in layout, layout.family).toBe(false);
        }
    });

    it("a candle chart pans and zooms within a level as a transform: no layout runs", () => {
        const n = 10_000;
        const x = Float64Array.from({ length: n }, (_, i) => i);
        const open = Float64Array.from(x, (i) => 100 + Math.sin(i / 10) * 5);
        const close = Float64Array.from(
            x,
            (i) => 100 + Math.sin((i + 1) / 10) * 5,
        );
        const high = Float64Array.from(open, (v, i) =>
            Math.max(v, close[i] as number),
        ).map((v) => v + 1);
        const low = Float64Array.from(open, (v, i) =>
            Math.min(v, close[i] as number),
        ).map((v) => v - 1);
        const volume = Float64Array.from(x, (i) => 10 + (i % 4));
        const { engine, model, fake, element, runs } = chart(
            createStatsLayout(),
            {
                version: 1,
                axes: AXES,
                series: [
                    {
                        id: "c",
                        kind: "candlestick",
                        xAxisId: "x",
                        yAxisId: "y",
                    },
                ],
            } as ChartDocument,
            { c: { x, y: close, fields: { open, high, low, volume } } },
        );
        model.run("viewport.zoom", { axisId: "x", domain: [2000, 4000] });
        const first = engine.get("view");
        const before = runs();
        // a zoom within the level, then a pan within the window
        model.run("viewport.zoom", { axisId: "x", domain: [2100, 3800] });
        drag(element, fake);
        const last = engine.get("view");
        expect(last.axisBy.x?.domain).not.toEqual(first.axisBy.x?.domain);
        expect(runs()).toBe(before);
        expect(last.layout?.marks.length).toBeGreaterThan(0);
    });

    it("a plane map pans and zooms as a transform: no layout, no projection", () => {
        const square = (lon: number, lat: number): GeoPosition[] => [
            [lon, lat],
            [lon + 20, lat],
            [lon + 20, lat + 20],
            [lon, lat + 20],
            [lon, lat],
        ];
        const features: GeoFeature[] = [0, 1, 2].map((i) => ({
            type: "Feature",
            id: `c${i}`,
            geometry: {
                type: "Polygon",
                coordinates: [square(-30 + i * 20, 0)],
            },
        }));
        const { engine, fake, element, runs } = chart(
            createGeoLayout({ features, projection: "equirectangular" }),
            {
                version: 1,
                axes: AXES,
                series: [{ id: "regions", kind: "region" }],
            } as ChartDocument,
            {
                regions: {
                    x: Float64Array.of(0, 1, 2),
                    y: Float64Array.of(10, 20, 30),
                },
            },
        );
        const before = runs();
        const first = engine.get("view").layout;
        element.dispatchEvent(
            input("wheel", { deltaY: -40, clientX: 500, clientY: 200 }),
        );
        fake.frame();
        fake.advance(400);
        // the map's own drag is a gesture the painters step as a pan (`is("pressing")`)
        element.dispatchEvent(
            input("pointerdown", { clientX: 400, clientY: 200, button: 0 }),
        );
        element.dispatchEvent(
            input("pointermove", { clientX: 440, clientY: 210, buttons: 1 }),
        );
        fake.frame();
        expect(engine.is("pressing")).toBe(true);
        expect(engine.is("panning")).toBe(false);
        element.dispatchEvent(
            input("pointerup", { clientX: 440, clientY: 210 }),
        );
        fake.frame();
        expect(engine.is("pressing")).toBe(false);
        drag(element, fake);
        const last = engine.get("view").layout;
        expect(runs()).toBe(before);
        expect(last).not.toBe(first);
    });

    it("a points map zoomed to a new level keeps its buffers and index: only the land is new", () => {
        const features: GeoFeature[] = [
            {
                type: "Feature",
                id: "land",
                geometry: {
                    type: "Polygon",
                    coordinates: [
                        [
                            [-60, -30],
                            [60, -30],
                            [60, 30],
                            [-60, 30],
                            [-60, -30],
                        ],
                    ],
                },
            },
        ];
        const count = 400;
        const { engine, fake, element, runs } = chart(
            createGeoLayout({ features, projection: "equirectangular" }),
            {
                version: 1,
                axes: AXES,
                series: [{ id: "places", kind: "geo-point" }],
            } as ChartDocument,
            {
                places: {
                    x: Float64Array.from(
                        { length: count },
                        (_, i) => (i % 40) * 3 - 60,
                    ),
                    y: Float64Array.from(
                        { length: count },
                        (_, i) => Math.floor(i / 40) * 5 - 25,
                    ),
                    sorted: false,
                },
            },
        );
        const first = engine.get("view").layout;
        if (!first || !("buffers" in first)) throw new Error("no buffer view");
        const before = runs();
        // zoom in far enough to cross simplification levels
        for (let step = 0; step < 20; step++) {
            element.dispatchEvent(
                input("wheel", { deltaY: -120, clientX: 500, clientY: 200 }),
            );
            fake.frame();
        }
        fake.advance(400);
        const last = engine.get("view").layout;
        if (!last || !("buffers" in last)) throw new Error("no buffer view");
        expect(runs()).toBeGreaterThan(before);
        expect(last.buffers).toBe(first.buffers);
        expect(last.index).toBe(first.index);
        expect(last.guides).not.toBe(first.guides);
        // the kept index answers through the new transform
        const placed = last.marks[0];
        if (!placed) throw new Error("no mark in view");
        expect(last.hit(placed.x, placed.y)).toMatchObject({
            seriesId: "places",
            index: placed.index,
        });
    });

    it("a 3D camera step projects no point: the marks are projected only when read", () => {
        const layout = createSceneLayout({
            home: { yaw: 0, pitch: 0, distance: 5, target: [0, 0, 0] },
        });
        const { fake, element } = chart(
            layout,
            {
                version: 1,
                axes: [],
                series: [{ id: "points", kind: "scatter-3d" }],
            } as ChartDocument,
            {
                points: {
                    x: Float64Array.of(0, 10, 0, 10),
                    y: Float64Array.of(0, 0, 10, 10),
                    fields: { z: Float64Array.of(0, 0, 0, 10) },
                    sorted: false,
                },
            },
        );
        element.dispatchEvent(
            input("pointerdown", { clientX: 500, clientY: 200, button: 0 }),
        );
        // the press hits at the camera it starts from; the steps that follow project nothing
        const projected = layout.projected();
        for (let x = 520; x <= 600; x += 20) {
            element.dispatchEvent(
                input("pointermove", { clientX: x, clientY: 200, buttons: 1 }),
            );
            fake.frame();
        }
        expect(layout.projected()).toBe(projected);
        element.dispatchEvent(
            input("pointerup", { clientX: 600, clientY: 200 }),
        );
    });

    it("the force simulation steps in the worker, never on the main thread", () => {
        // two ports joined by a queue: messages arrive when `deliver` runs, as a worker's would
        type Listener = (event: { data?: unknown }) => void;
        const queue: (() => void)[] = [];
        const port = () => {
            const listeners = new Set<Listener>();
            return {
                listeners,
                addEventListener: (_type: "message", listener: Listener) =>
                    listeners.add(listener),
                removeEventListener: (_type: "message", listener: Listener) =>
                    listeners.delete(listener),
            };
        };
        const page = port();
        const worker = port();
        const sent: string[] = [];
        const pagePort = {
            ...page,
            postMessage: (message: unknown) => {
                // cloned as a real port does: a function in a message throws
                const data = structuredClone(message);
                sent.push((data as { type: string }).type);
                queue.push(() => {
                    for (const listener of worker.listeners) listener({ data });
                });
            },
        } as unknown as WorkerPort;
        const workerPort = {
            ...worker,
            postMessage: (data: unknown) =>
                queue.push(() => {
                    for (const listener of page.listeners) listener({ data });
                }),
        } as unknown as WorkerPort;
        const deliver = () => {
            for (const job of queue.splice(0)) job();
        };
        serveForceSimulation(workerPort);

        const nodes = Array.from({ length: 6 }, (_, i) => ({ id: `n${i}` }));
        const links = [1, 2, 3, 4, 5].map((i) => ({
            source: "n0",
            target: `n${i}`,
        }));
        const result = graphData(nodes, links);
        if (!result.ok) throw new Error(result.error.message);
        const layout = createGraphLayout({
            simulation: forceWorkerSimulation(pagePort),
        });
        const { engine, fake } = chart(
            layout,
            {
                version: 1,
                axes: [],
                series: [
                    { id: "nodes", kind: "node" },
                    { id: "links", kind: "link" },
                ],
            } as ChartDocument,
            { nodes: result.value.nodes, links: result.value.links },
        );
        const node = () =>
            engine
                .get("view")
                .layout?.marks.find(
                    (mark) => mark.part === "node" && mark.index === 1,
                );
        const start = node();
        // frames without the worker's answers move nothing
        fake.frame();
        fake.frame();
        expect(node()?.x).toBe(start?.x);
        expect(sent[0]).toBe("force-start");
        for (let i = 0; i < 20; i++) {
            deliver();
            fake.frame();
        }
        expect(
            sent.filter((type) => type === "force-next").length,
        ).toBeGreaterThan(5);
        expect(node()?.x).not.toBe(start?.x);
    });

    it("an animated layout starts stepping at its first size, measured after the first frame", () => {
        const nodes = Array.from({ length: 6 }, (_, i) => ({ id: `n${i}` }));
        const links = [1, 2, 3, 4, 5].map((i) => ({
            source: "n0",
            target: `n${i}`,
        }));
        const result = graphData(nodes, links);
        if (!result.ok) throw new Error(result.error.message);
        const layout = createGraphLayout();
        const data = createChartData();
        data.set("nodes", result.value.nodes);
        data.set("links", result.value.links);
        const model = createChartModel({
            version: 1,
            axes: [],
            series: [
                { id: "nodes", kind: "node" },
                { id: "links", kind: "link" },
            ],
        } as ChartDocument);
        const fake = createFakeHost();
        // a browser's ResizeObserver: the size comes later, not at `observe`
        let measure:
            | ((size: { width: number; height: number }) => void)
            | undefined;
        const host = {
            ...fake.host,
            observeSize: (
                _element: unknown,
                callback: (size: { width: number; height: number }) => void,
            ) => {
                measure = callback;
                return () => undefined;
            },
        };
        const engine = createChartEngine({ model, data, host, layout });
        engine.adapter.attach(fakeElement());
        fake.frame();
        expect(engine.get("view").layout).toBeUndefined();
        measure?.({ width: 600, height: 400 });
        const node = () =>
            engine
                .get("view")
                .layout?.marks.find(
                    (mark) => mark.part === "node" && mark.index === 1,
                );
        const start = node();
        expect(start).toBeDefined();
        for (let i = 0; i < 5; i++) fake.frame();
        expect(node()?.x).not.toBe(start?.x);
    });
});
