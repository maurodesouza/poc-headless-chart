// `scatter-300k` (and Q7's 1 M, 5 M and 10 M) in ECharts 6 (canvas): six scatter series in large
// mode (`large: true`, its documented path for big scatter sets, which also renders progressively:
// 5 000 points a step above 10 000, ECharts' own defaults for large mode), zoom and pan by the
// `inside` data zoom on x, an item tooltip on hover. Configured from ECharts' documented options; nothing here is copied into
// packages/*.
import * as echarts from "echarts";
import { chartFrame } from "../kit/chart-frame.ts";
import { clusters } from "../kit/clusters.ts";
import { probe } from "../kit/probe.ts";

export function scatterEcharts(root: HTMLElement, points = 300_000): void {
    const container = chartFrame(
        root,
        `ECharts: scatter-${points === 300_000 ? "300k" : `${points / 1_000_000}m`}`,
    );
    const data = clusters.create(points);
    const chart = echarts.init(container, undefined, { renderer: "canvas" });
    chart.on("finished", () => probe.firstRender());
    chart.setOption({
        animation: false,
        grid: { left: 48, right: 16, top: 40, bottom: 28 },
        legend: { top: 8, right: 16 },
        tooltip: { trigger: "item" },
        dataset: data.map((cluster) => ({
            dimensions: ["x", "y"],
            source: { x: cluster.x, y: cluster.y },
        })),
        xAxis: { type: "value", scale: true },
        yAxis: { type: "value", scale: true },
        dataZoom: [{ type: "inside", xAxisIndex: 0, filterMode: "none" }],
        series: data.map((_, index) => ({
            type: "scatter",
            name: clusters.names[index],
            datasetIndex: index,
            encode: { x: "x", y: "y" },
            large: true,
            symbolSize: 2,
            itemStyle: { color: clusters.colors[index] },
        })),
    });
}
