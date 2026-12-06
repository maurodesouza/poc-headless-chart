// Q8 baselines: the flow and network families in ECharts 6: the playground's energy sankey, and
// the community graph (5 000 nodes by default) under ECharts' force layout, draggable. Configured
// from ECharts' documented options; nothing here is copied into packages/*.
import { communityGraph } from "@poc/datasets";
import * as echarts from "echarts";
import { chartFrame } from "../kit/chart-frame.ts";
import { probe } from "../kit/probe.ts";

const FLOWS: readonly [string, string, number][] = [
    ["Coal", "Electricity", 32],
    ["Coal", "Industry", 12],
    ["Gas", "Electricity", 28],
    ["Gas", "Heat", 22],
    ["Gas", "Industry", 9],
    ["Nuclear", "Electricity", 24],
    ["Wind", "Electricity", 18],
    ["Solar", "Electricity", 9],
    ["Solar", "Heat", 3],
    ["Electricity", "Homes", 34],
    ["Electricity", "Industry", 30],
    ["Electricity", "Transport", 8],
    ["Electricity", "Losses", 39],
    ["Heat", "Homes", 19],
    ["Heat", "Industry", 6],
];

export function sankeyEcharts(root: HTMLElement): void {
    const container = chartFrame(root, "ECharts: sankey");
    const chart = echarts.init(container, undefined, { renderer: "canvas" });
    chart.on("finished", () => probe.firstRender());
    const names = [
        ...new Set(FLOWS.flatMap(([source, target]) => [source, target])),
    ];
    chart.setOption({
        animation: false,
        tooltip: {},
        series: [
            {
                type: "sankey",
                data: names.map((name) => ({ name })),
                links: FLOWS.map(([source, target, value]) => ({
                    source,
                    target,
                    value,
                })),
                emphasis: { focus: "adjacency" },
            },
        ],
    });
}

export function graphEcharts(root: HTMLElement, nodes = 5000): void {
    const container = chartFrame(root, `ECharts: graph, ${nodes} nodes`);
    const graph = communityGraph({ nodes, groups: 8, density: 1.3, seed: 11 });
    const chart = echarts.init(container, undefined, { renderer: "canvas" });
    chart.on("finished", () => probe.firstRender());
    chart.setOption({
        animation: false,
        tooltip: {},
        series: [
            {
                type: "graph",
                layout: "force",
                draggable: true,
                // zoom and pan, as the playground's graph (Epic H: every interaction measured)
                roam: true,
                symbolSize: 4,
                data: graph.nodes.map((node) => ({
                    name: node.id,
                    category: node.group,
                })),
                categories: Array.from({ length: 8 }, (_, group) => ({
                    name: `${group + 1}`,
                })),
                links: graph.links,
                force: { repulsion: 12, edgeLength: 14 },
                lineStyle: { opacity: 0.4, width: 0.5 },
            },
        ],
    });
}
