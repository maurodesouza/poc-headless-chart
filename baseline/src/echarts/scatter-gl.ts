// Q7's WebGL scatter in ECharts GL 2.1 (on ECharts 6): six `scatterGL` series fed flat
// `Float32Array`s (x, y pairs), with ECharts GL's documented high-volume settings (`large: true`,
// `progressive: 1e6`; 2 px opaque points, as on the other pages), zoom and pan by the `inside`
// data zoom on x, an item tooltip on hover. Configured from ECharts GL's documented options and
// examples; nothing here is copied into packages/*.
import * as echarts from "echarts";
import "echarts-gl";
import { chartFrame } from "../kit/chart-frame.ts";
import { clusters } from "../kit/clusters.ts";
import { probe } from "../kit/probe.ts";

export async function scatterEchartsGl(
    root: HTMLElement,
    points: number,
): Promise<void> {
    const container = chartFrame(
        root,
        `ECharts GL: scatter-${points / 1_000_000}m`,
    );
    // 5 M and more: made in a worker, as the playground's (the app's cost, not the chart's)
    const data =
        points >= 5_000_000
            ? await clusters.load(points)
            : clusters.create(points);
    const chart = echarts.init(container, undefined, { renderer: "canvas" });
    probe.echarts(chart);
    // the flat x, y pairs scatterGL reads, made by the page (`poc:prepare`)
    performance.mark("poc:prepare:start");
    const flats = data.map((cluster) => {
        const flat = new Float32Array(cluster.x.length * 2);
        for (let i = 0; i < cluster.x.length; i++) {
            flat[2 * i] = cluster.x[i] as number;
            flat[2 * i + 1] = cluster.y[i] as number;
        }
        return flat;
    });
    performance.measure("poc:prepare", "poc:prepare:start");
    chart.setOption({
        animation: false,
        grid: { left: 48, right: 16, top: 40, bottom: 28 },
        legend: { top: 8, right: 16 },
        tooltip: { trigger: "item" },
        xAxis: { type: "value", scale: true },
        yAxis: { type: "value", scale: true },
        dataZoom: [{ type: "inside", xAxisIndex: 0, filterMode: "none" }],
        series: flats.map((flat, index) => ({
            type: "scatterGL",
            name: clusters.names[index],
            dimensions: ["x", "y"],
            data: flat,
            large: true,
            progressive: 1e6,
            symbolSize: 2,
            itemStyle: { color: clusters.colors[index], opacity: 1 },
        })),
    });
}
