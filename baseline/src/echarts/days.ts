// Q4 and Q5 baselines: the playground's year of days (two random walks of 365 points, seed 5,
// one a day through 2025) as an ECharts 6 line chart: wheel zoom and drag pan by the `inside`
// data zoom, an axis tooltip. The a11y-line, ai-driven, cross-filter, undo and url-state pages
// draw this chart; their extras (the model API, the URL, the history) have no ECharts part.
// Configured from ECharts' documented options; nothing here is copied into packages/*.
import { randomWalk } from "@poc/datasets";
import * as echarts from "echarts";
import { chartFrame } from "../kit/chart-frame.ts";
import { probe } from "../kit/probe.ts";

export function daysEcharts(root: HTMLElement): void {
    const container = chartFrame(root, "ECharts: a year of days");
    const data = randomWalk({
        points: 365,
        series: 2,
        seed: 5,
        start: Date.UTC(2025, 0, 1),
        step: 86_400_000,
    });
    const chart = echarts.init(container, undefined, { renderer: "canvas" });
    chart.on("finished", () => probe.firstRender());
    chart.setOption({
        animation: false,
        grid: { left: 56, right: 16, top: 40, bottom: 28 },
        legend: { top: 8, right: 16 },
        tooltip: { trigger: "axis" },
        xAxis: { type: "time" },
        yAxis: { type: "value", scale: true },
        dataZoom: [{ type: "inside", xAxisIndex: 0, filterMode: "none" }],
        series: data.map((series, index) => ({
            type: "line",
            name: `Day ${index + 1}`,
            showSymbol: false,
            data: Array.from(series.x, (x, i) => [x, series.y[i]]),
        })),
    });
}
