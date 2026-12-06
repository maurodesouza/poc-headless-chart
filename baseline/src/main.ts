// The baseline app (private): the Q1, Q2, Q7 and Q8 scenarios in ECharts, ECharts GL and uPlot, for
// comparison only (AGENTS.md rule 6), at `/<library>/<scenario>`. uPlot has no 5 M and 10 M pages:
// it drew 1 M points at under one frame a second (docs/reports/performance.md).
import { candlesEcharts, heatmapEcharts } from "./echarts/candles.ts";
import { graphEcharts, sankeyEcharts } from "./echarts/flow.ts";
import { hierarchyEcharts } from "./echarts/hierarchy.ts";
import { lineEcharts } from "./echarts/line-1m.ts";
import { scatterEcharts } from "./echarts/scatter-300k.ts";
import { scatterEchartsGl } from "./echarts/scatter-gl.ts";
import { candlesUplot } from "./uplot/candles.ts";
import { lineUplot } from "./uplot/line-1m.ts";
import { scatterUplot } from "./uplot/scatter-300k.ts";

const PAGES: Record<string, (root: HTMLElement) => void> = {
    "/echarts/line-1m": lineEcharts,
    "/uplot/line-1m": lineUplot,
    "/echarts/scatter-300k": scatterEcharts,
    "/uplot/scatter-300k": scatterUplot,
    "/echarts/scatter-1m": (root) => scatterEcharts(root, 1_000_000),
    "/uplot/scatter-1m": (root) => scatterUplot(root, 1_000_000),
    "/echarts/scatter-5m": (root) => scatterEcharts(root, 5_000_000),
    "/echarts-gl/scatter-5m": (root) => scatterEchartsGl(root, 5_000_000),
    "/echarts/scatter-10m": (root) => scatterEcharts(root, 10_000_000),
    "/echarts-gl/scatter-10m": (root) => scatterEchartsGl(root, 10_000_000),
    "/echarts-gl/scatter-1m": (root) => scatterEchartsGl(root, 1_000_000),
    "/echarts/line-10m": (root) => lineEcharts(root, 10),
    "/uplot/line-10m": (root) => lineUplot(root, 10),
    "/echarts/treemap": (root) => hierarchyEcharts(root, "treemap"),
    "/echarts/sunburst": (root) => hierarchyEcharts(root, "sunburst"),
    "/echarts/sankey": sankeyEcharts,
    "/echarts/graph-5k": (root) => graphEcharts(root, 5000),
    "/echarts/candles-1m": (root) => candlesEcharts(root),
    "/uplot/candles-1m": (root) => candlesUplot(root),
    "/echarts/heatmap": heatmapEcharts,
};

const root = document.getElementById("root");
if (root) {
    const page = PAGES[location.pathname];
    if (page) {
        page(root);
    } else {
        const heading = document.createElement("h1");
        heading.textContent = "Baseline";
        const list = document.createElement("ul");
        for (const path of Object.keys(PAGES)) {
            const item = document.createElement("li");
            const link = document.createElement("a");
            link.href = path;
            link.textContent = path;
            item.append(link);
            list.append(item);
        }
        root.append(heading, list);
    }
}
