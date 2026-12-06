// A layout view of every family (polar, hierarchy, flow, network, statistical, financial, matrix,
// geographic), each from its own layout over a small data set, plus a view with one mark of every
// shape kind: the fixtures the pipeline's buffers, index and painters are checked against.
import { createChartData } from "../../src/data/create-chart-data.ts";
import type { SeriesData } from "../../src/data/series-data.ts";
import { createChartEngine } from "../../src/engine/chart-engine.ts";
import { createGeoLayout } from "../../src/geo/create-geo-layout.ts";
import type { GeoFeature, GeoPosition } from "../../src/geo/geo-json.ts";
import { createGraphLayout } from "../../src/layout/force/create-graph-layout.ts";
import { graphData } from "../../src/layout/graph/graph-data.ts";
import { createHierarchyLayout } from "../../src/layout/hierarchy/create-hierarchy-layout.ts";
import { hierarchyData } from "../../src/layout/hierarchy/hierarchy-data.ts";
import { createSankeyLayout } from "../../src/layout/sankey/create-sankey-layout.ts";
import type { ChartLayout } from "../../src/marks/chart-layout.ts";
import type { LayoutView } from "../../src/marks/layout-view.ts";
import type { Mark } from "../../src/marks/mark.ts";
import type { ChartDocument } from "../../src/model/chart-types.ts";
import { createChartModel } from "../../src/model/create-chart-model.ts";
import { createPolarLayout } from "../../src/polar/create-polar-layout.ts";
import { createStatsLayout } from "../../src/stats/create-stats-layout.ts";
import { binValues } from "../../src/transform/bin-values.ts";
import { createFakeHost, fakeElement } from "./fake-host.ts";
import { referenceView } from "./reference-marks.ts";

export interface FamilyView {
    readonly name: string;
    readonly view: LayoutView;
    /** the slop the family's view hits with */
    readonly slop: number;
}

function viewOf(
    layout: ChartLayout,
    document: ChartDocument,
    series: Record<string, SeriesData & { sorted?: boolean }>,
    frames = 0,
): LayoutView {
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
    engine.adapter.attach(fakeElement());
    for (let i = 0; i < frames; i++) fake.frame();
    const view = engine.get("view").layout;
    if (!view) throw new Error("no layout view");
    return view;
}

const AXES: ChartDocument["axes"] = [
    { id: "x", dimension: "x", scale: "linear" },
    { id: "y", dimension: "y", scale: "linear" },
];
const values = (...list: number[]) => ({
    x: Float64Array.from(list, (_, index) => index),
    y: Float64Array.from(list),
});
const doc = (...kinds: [string, string][]): ChartDocument => ({
    version: 1,
    axes: AXES,
    series: kinds.map(([id, kind]) => ({
        id,
        kind,
        xAxisId: "x",
        yAxisId: "y",
    })) as ChartDocument["series"],
});
const layoutDoc = (...kinds: [string, string][]): ChartDocument => ({
    version: 1,
    axes: [],
    series: kinds.map(([id, kind]) => ({
        id,
        kind,
    })) as ChartDocument["series"],
});

function candles(n: number) {
    const x = Float64Array.from({ length: n }, (_, i) => i);
    const open = Float64Array.from(x, (i) => 100 + Math.sin(i / 10) * 5);
    const close = Float64Array.from(x, (i) => 100 + Math.sin((i + 1) / 10) * 5);
    const high = Float64Array.from(
        x,
        (i) => Math.max(open[i] as number, close[i] as number) + 1,
    );
    const low = Float64Array.from(
        x,
        (i) => Math.min(open[i] as number, close[i] as number) - 1,
    );
    const volume = Float64Array.from(x, (i) => 10 + (i % 4));
    return { x, y: close, fields: { open, high, low, volume } };
}

const square = (lon: number, lat: number, size: number): GeoPosition[] => [
    [lon, lat],
    [lon + size, lat],
    [lon + size, lat + size],
    [lon, lat + size],
    [lon, lat],
];

function geoView(): LayoutView {
    const features: GeoFeature[] = [];
    for (let row = 0; row < 3; row++) {
        for (let column = 0; column < 3; column++) {
            features.push({
                type: "Feature",
                id: `c${row}${column}`,
                geometry: {
                    type: "Polygon",
                    coordinates: [
                        square(-30 + column * 20, -30 + row * 20, 20),
                        // a hole in the middle cell
                        ...(row === 1 && column === 1
                            ? [square(-5, -5, 10).reverse()]
                            : []),
                    ],
                },
            });
        }
    }
    return viewOf(
        createGeoLayout({
            features,
            projection: "equirectangular",
            graticule: 30,
        }),
        {
            version: 1,
            axes: AXES,
            series: [
                { id: "regions", kind: "region" },
                { id: "cities", kind: "geo-point" },
            ],
        } as ChartDocument,
        {
            regions: {
                x: Float64Array.from({ length: 9 }, (_, i) => i),
                y: Float64Array.from({ length: 9 }, (_, i) => (i + 1) * 10),
            },
            cities: {
                x: Float64Array.of(-20, 0, 25),
                y: Float64Array.of(-20, 0, 25),
                fields: { size: Float64Array.of(1, 4, 9) },
                sorted: false,
            },
        },
    );
}

function graphView(): LayoutView {
    const nodes = Array.from({ length: 12 }, (_, i) => ({
        id: `n${i}`,
        value: 1 + (i % 3),
    }));
    const links = nodes.slice(1).map((node, i) => ({
        source: `n${Math.floor(i / 3)}`,
        target: node.id,
    }));
    const result = graphData(nodes, links);
    if (!result.ok) throw new Error(result.error.message);
    return viewOf(
        createGraphLayout(),
        layoutDoc(["nodes", "node"], ["links", "link"]),
        { nodes: result.value.nodes, links: result.value.links },
        300,
    );
}

function sankeyView(): LayoutView {
    const nodes = ["coal", "gas", "power", "homes", "industry"].map((id) => ({
        id,
    }));
    const result = graphData(nodes, [
        { source: "coal", target: "power", value: 6 },
        { source: "gas", target: "power", value: 4 },
        { source: "power", target: "homes", value: 3 },
        { source: "power", target: "industry", value: 7 },
        { source: "gas", target: "industry", value: 2 },
    ]);
    if (!result.ok) throw new Error(result.error.message);
    return viewOf(
        createSankeyLayout(),
        layoutDoc(["nodes", "node"], ["links", "link"]),
        { nodes: result.value.nodes, links: result.value.links },
    );
}

function hierarchyView(kind: "treemap" | "sunburst" | "icicle"): LayoutView {
    const result = hierarchyData([
        { id: "all" },
        { id: "a", parentId: "all" },
        { id: "a1", parentId: "a", value: 1 },
        { id: "a2", parentId: "a", value: 3 },
        { id: "b", parentId: "all", value: 2 },
        { id: "c", parentId: "all" },
        { id: "c1", parentId: "c", value: 2 },
    ]);
    if (!result.ok) throw new Error(result.error.message);
    return viewOf(
        createHierarchyLayout({ padding: 0 }),
        layoutDoc(["tree", kind]),
        { tree: result.value.values },
    );
}

/** One mark of every shape kind, some overlapping, in pixels. */
export function everyShapeMarks(): Mark[] {
    const at = (
        index: number,
        shape: Mark["shape"],
        x: number,
        y: number,
        extras: Partial<Mark> = {},
    ): Mark => ({ seriesId: "s", index, shape, x, y, value: index, ...extras });
    return [
        at(
            0,
            {
                type: "arc",
                cx: 120,
                cy: 120,
                innerRadius: 30,
                outerRadius: 80,
                startAngle: 0.3,
                endAngle: 2.2,
            },
            150,
            100,
        ),
        at(1, { type: "rect", x: 200, y: 40, width: 60, height: 90 }, 230, 85),
        at(2, { type: "circle", cx: 300, cy: 200, r: 6 }, 300, 200, {
            part: "dot",
        }),
        at(
            3,
            {
                type: "polygon",
                rings: [
                    Float64Array.of(320, 40, 420, 40, 420, 140, 320, 140),
                    Float64Array.of(350, 70, 390, 70, 390, 110, 350, 110),
                ],
            },
            370,
            55,
            { tone: 0.5 },
        ),
        at(
            4,
            {
                type: "polyline",
                points: Float64Array.of(40, 260, 120, 220, 200, 280, 260, 240),
                width: 3,
            },
            120,
            220,
        ),
        at(
            5,
            {
                type: "ribbon",
                x0: 280,
                y0: 260,
                x1: 440,
                y1: 320,
                thickness: 20,
            },
            360,
            290,
            { depth: 2 },
        ),
        at(
            6,
            {
                type: "candle",
                x: 460,
                width: 14,
                open: 120,
                high: 60,
                low: 200,
                close: 90,
                style: "candle",
            },
            467,
            90,
            { fields: { open: 1, high: 2, low: 0.5, close: 1.5 } },
        ),
        at(
            7,
            {
                type: "candle",
                x: 490,
                width: 14,
                open: 90,
                high: 50,
                low: 180,
                close: 140,
                style: "ohlc",
            },
            497,
            140,
            { fields: { open: 1.5, high: 2.5, low: 0.4, close: 1 } },
        ),
        at(
            8,
            {
                type: "box",
                x: 520,
                width: 30,
                min: 240,
                q1: 200,
                median: 170,
                q3: 140,
                max: 90,
            },
            535,
            170,
        ),
        at(9, { type: "circle", cx: 230, cy: 85, r: 4 }, 230, 85),
    ];
}

/** Every family's layout view. */
export function familyViews(): FamilyView[] {
    const stats = (
        document: ChartDocument,
        series: Record<string, SeriesData & { sorted?: boolean }>,
    ) => viewOf(createStatsLayout(), document, series);
    const bins = binValues([1, 2, 2, 3, 3, 3, 9], { count: 5 });
    const DAY = 86_400_000;
    const start = Date.UTC(2026, 5, 1);
    const days = Float64Array.from({ length: 30 }, (_, i) => start + i * DAY);
    return [
        {
            name: "pie",
            view: viewOf(createPolarLayout(), layoutDoc(["p", "pie"]), {
                p: values(1, 2, 3, 0.2),
            }),
            slop: 4,
        },
        {
            name: "donut",
            view: viewOf(
                createPolarLayout({ innerRadius: 0.5 }),
                layoutDoc(["p", "pie"]),
                { p: values(3, 1, 2) },
            ),
            slop: 4,
        },
        {
            name: "radar",
            view: viewOf(
                createPolarLayout(),
                layoutDoc(["a", "radar"], ["b", "radar"]),
                { a: values(10, 5, 10, 5), b: values(2, 4, 6, 8) },
            ),
            slop: 4,
        },
        {
            name: "gauge",
            view: viewOf(
                createPolarLayout({ bands: [30, 70, 100] }),
                layoutDoc(["g", "gauge"]),
                { g: values(50) },
            ),
            slop: 4,
        },
        {
            name: "polar-bar",
            view: viewOf(
                createPolarLayout({ max: 10 }),
                layoutDoc(["a", "polar-bar"], ["b", "polar-bar"]),
                { a: values(5, 5, 5, 5), b: values(5, 0, 5, 5) },
            ),
            slop: 4,
        },
        { name: "treemap", view: hierarchyView("treemap"), slop: 4 },
        { name: "sunburst", view: hierarchyView("sunburst"), slop: 4 },
        { name: "icicle", view: hierarchyView("icicle"), slop: 4 },
        { name: "sankey", view: sankeyView(), slop: 4 },
        { name: "network", view: graphView(), slop: 4 },
        {
            name: "histogram",
            view: stats(doc(["h", "histogram"]), { h: bins }),
            slop: 2,
        },
        {
            name: "box",
            view: stats(doc(["a", "box"], ["b", "box"]), {
                a: {
                    x: new Float64Array(10).fill(0),
                    y: Float64Array.of(1, 2, 3, 4, 5, 6, 7, 8, 9, 100),
                },
                b: {
                    x: new Float64Array(5).fill(1),
                    y: Float64Array.of(2, 4, 6, 8, 10),
                },
            }),
            slop: 2,
        },
        {
            name: "violin",
            view: stats(doc(["a", "violin"]), {
                a: {
                    x: new Float64Array(10).fill(0),
                    y: Float64Array.of(1, 2, 3, 4, 5, 6, 7, 8, 9, 10),
                },
            }),
            slop: 2,
        },
        {
            name: "candlestick",
            view: stats(doc(["c", "candlestick"]), { c: candles(60) }),
            slop: 2,
        },
        {
            name: "ohlc",
            view: stats(doc(["c", "ohlc"]), { c: candles(2000) }),
            slop: 2,
        },
        {
            name: "heatmap",
            view: stats(doc(["m", "heatmap"]), {
                m: {
                    x: Float64Array.of(0, 0, 1, 1, 2, 2),
                    y: Float64Array.of(0, 1, 0, 1, 0, 1),
                    fields: { value: Float64Array.of(0, 10, 20, 30, 40, 50) },
                },
            }),
            slop: 2,
        },
        {
            name: "calendar",
            view: stats(layoutDoc(["cal", "calendar"]), {
                cal: { x: days, y: Float64Array.from(days, (_, i) => i) },
            }),
            slop: 2,
        },
        { name: "geo", view: geoView(), slop: 4 },
        {
            name: "every shape",
            view: referenceView({
                marks: everyShapeMarks(),
                frame: {
                    x: 0,
                    y: 0,
                    width: 600,
                    height: 340,
                    cx: 300,
                    cy: 170,
                    radius: 170,
                    innerRadius: 0,
                },
            }),
            slop: 4,
        },
    ];
}
