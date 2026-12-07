// `line-1m` in ECharts 6 (canvas): three line series over typed-array datasets, LTTB sampling (its
// built-in downsampler), zoom and pan by the `inside` data zoom (wheel and drag), an axis tooltip.
// Configured from ECharts' documented options; nothing here is copied into packages/*.
import * as echarts from "echarts";
import { chartFrame } from "../kit/chart-frame.ts";
import { probe } from "../kit/probe.ts";
import { walks } from "../kit/walks.ts";

export function lineEcharts(
    root: HTMLElement,
    count = 3,
    options: { area?: boolean } = {},
): void {
    const container = chartFrame(
        root,
        `ECharts: ${count === 3 ? "line-1m" : `line-${count}m`}${options.area ? " (areas)" : ""}`,
    );
    const data = walks.create(count);
    const chart = echarts.init(container, undefined, { renderer: "canvas" });
    // before `setOption`, which may render and finish synchronously
    chart.on("finished", () => probe.firstRender());
    chart.setOption({
        animation: false,
        grid: { left: 56, right: 16, top: 40, bottom: 28 },
        legend: { top: 8, right: 16 },
        tooltip: { trigger: "axis", axisPointer: { type: "line" } },
        dataset: data.map((series) => ({
            dimensions: ["x", "y"],
            source: { x: series.x, y: series.y },
        })),
        xAxis: { type: "time" },
        yAxis: { type: "value", scale: true },
        dataZoom: [{ type: "inside", xAxisIndex: 0, filterMode: "none" }],
        series: data.map((_, index) => ({
            type: "line",
            name: walks.nameOf(index),
            datasetIndex: index,
            encode: { x: "x", y: "y" },
            sampling: "lttb",
            showSymbol: false,
            lineStyle: { width: 1.25, color: walks.colorOf(index) },
            itemStyle: { color: walks.colorOf(index) },
            ...(options.area ? { areaStyle: { opacity: 0.2 } } : {}),
        })),
    });
}
