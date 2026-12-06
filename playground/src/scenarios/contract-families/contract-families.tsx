// The contract page of the Q8 families (hidden): one bare chart per family, every part with no
// class and no children of the app's, so the e2e contract test can check that each rendered
// element carries `data-chart-part`, writes no text and no name, and styles only structurally.
import {
    Chart,
    type ChartData,
    type ChartDocument,
    type ChartLayout,
    createChartData,
} from "@poc/chart-react";
import { createGeoLayout, type GeoFeature } from "@poc/chart-react/geo";
import {
    createGraphLayout,
    createHierarchyLayout,
    createSankeyLayout,
    graphData,
    hierarchyData,
} from "@poc/chart-react/layout";
import { createPolarLayout } from "@poc/chart-react/polar";
import { createStatsLayout } from "@poc/chart-react/stats";
import { createSceneLayout } from "@poc/chart-react/webgl";
import { useMemo } from "react";

const silent = () => "";

function values(entries: Record<string, readonly number[]>): ChartData {
    const data = createChartData();
    for (const [id, list] of Object.entries(entries)) {
        data.set(id, {
            x: Float64Array.from(list, (_, index) => index),
            y: Float64Array.from(list),
        });
    }
    return data;
}

function hierarchy(): ChartData {
    const result = hierarchyData([
        { id: "r" },
        { id: "a", parentId: "r", value: 2 },
        { id: "b", parentId: "r" },
        { id: "b1", parentId: "b", value: 1 },
    ]);
    const data = createChartData();
    if (result.ok) data.set("t", result.value.values);
    return data;
}

function graph(): ChartData {
    const result = graphData(
        [{ id: "x" }, { id: "y" }, { id: "z" }],
        [
            { source: "x", target: "y", value: 2 },
            { source: "y", target: "z", value: 1 },
        ],
    );
    const data = createChartData();
    if (result.ok) {
        data.set("nodes", result.value.nodes);
        data.set("links", result.value.links);
    }
    return data;
}

/** two square countries side by side, the app's geometry */
const SQUARES: GeoFeature[] = [0, 1].map((column) => ({
    type: "Feature",
    geometry: {
        type: "Polygon",
        coordinates: [
            [
                [column * 20, 0],
                [column * 20 + 20, 0],
                [column * 20 + 20, 20],
                [column * 20, 20],
                [column * 20, 0],
            ],
        ],
    },
}));

const GRAPH_DOCUMENT: ChartDocument = {
    version: 1,
    axes: [],
    series: [
        { id: "nodes", kind: "node" },
        { id: "links", kind: "link" },
    ],
};

function Bare(props: {
    id: string;
    document: ChartDocument;
    data: ChartData;
    layout: ChartLayout;
}) {
    return (
        <div
            data-testid={`contract-${props.id}`}
            className="grid h-64 w-96 grid-rows-1"
        >
            <Chart.Root
                document={props.document}
                data={props.data}
                layout={props.layout}
            >
                <Chart.Plot>
                    <Chart.Guides />
                    <Chart.Marks />
                    <Chart.Marks selected />
                    <Chart.FocusIndicator />
                </Chart.Plot>
                <Chart.LiveRegion format={silent} />
            </Chart.Root>
        </div>
    );
}

export default function ContractFamilies() {
    const charts = useMemo(
        () => [
            {
                id: "polar",
                document: {
                    version: 1,
                    axes: [],
                    series: [
                        { id: "a", kind: "radar" },
                        { id: "g", kind: "gauge" },
                        { id: "p", kind: "pie" },
                    ],
                } satisfies ChartDocument,
                data: values({ a: [3, 5, 2, 4], g: [40], p: [1, 2, 3] }),
                layout: createPolarLayout({ bands: [50, 100] }),
            },
            {
                id: "hierarchy",
                document: {
                    version: 1,
                    axes: [],
                    series: [{ id: "t", kind: "sunburst" }],
                } satisfies ChartDocument,
                data: hierarchy(),
                layout: createHierarchyLayout(),
            },
            {
                id: "sankey",
                document: GRAPH_DOCUMENT,
                data: graph(),
                layout: createSankeyLayout(),
            },
            {
                id: "stats",
                document: {
                    version: 1,
                    axes: [
                        { id: "x", dimension: "x", scale: "linear" },
                        { id: "y", dimension: "y", scale: "linear" },
                    ],
                    series: [
                        { id: "b", kind: "box", xAxisId: "x", yAxisId: "y" },
                    ],
                } satisfies ChartDocument,
                data: (() => {
                    const data = createChartData();
                    data.set("b", {
                        x: new Float64Array(8),
                        y: Float64Array.of(1, 2, 3, 4, 5, 6, 7, 40),
                    });
                    return data;
                })(),
                layout: createStatsLayout(),
            },
            {
                id: "network",
                document: GRAPH_DOCUMENT,
                data: graph(),
                layout: createGraphLayout(),
            },
            {
                id: "geo",
                document: {
                    version: 1,
                    axes: [
                        { id: "x", dimension: "x", scale: "linear" },
                        { id: "y", dimension: "y", scale: "linear" },
                    ],
                    series: [
                        { id: "r", kind: "region" },
                        { id: "p", kind: "geo-point" },
                    ],
                } satisfies ChartDocument,
                data: (() => {
                    const data = values({ r: [1, 2] });
                    data.set(
                        "p",
                        {
                            x: Float64Array.of(5, 30),
                            y: Float64Array.of(5, 12),
                        },
                        { sorted: false },
                    );
                    return data;
                })(),
                layout: createGeoLayout({
                    features: SQUARES,
                    projection: "equirectangular",
                }),
            },
            {
                id: "3d",
                document: {
                    version: 1,
                    axes: [],
                    series: [{ id: "s", kind: "scatter-3d" }],
                } satisfies ChartDocument,
                data: (() => {
                    const data = createChartData();
                    data.set(
                        "s",
                        {
                            x: Float64Array.of(0, 1, 2),
                            y: Float64Array.of(2, 0, 1),
                            fields: { z: Float64Array.of(1, 2, 0) },
                        },
                        { sorted: false },
                    );
                    return data;
                })(),
                layout: createSceneLayout(),
            },
        ],
        [],
    );
    return (
        <div className="flex flex-wrap gap-4">
            {charts.map((chart) => (
                <Bare key={chart.id} {...chart} />
            ))}
        </div>
    );
}
