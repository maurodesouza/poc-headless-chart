// Q8 baselines for the 3D family in ECharts GL 2.1 (on ECharts 6): a `scatter3D` of the
// playground's three seeded clusters and a `surface` of its grid of heights, both in a `grid3D`
// turned, zoomed and panned by its orbit control. Configured from ECharts GL's documented options;
// nothing here is copied into packages/*.
import { clusters3d, surfaceGrid } from "@poc/datasets";
import * as echarts from "echarts";
import "echarts-gl";
import { chartFrame } from "../kit/chart-frame.ts";
import { probe } from "../kit/probe.ts";

const COLORS = ["#2563eb", "#db2777", "#059669"];

export function scatter3dEchartsGl(root: HTMLElement, perCluster = 500): void {
    const container = chartFrame(root, "ECharts GL: scatter-3d");
    const clusters = clusters3d({ perCluster, seed: 33 });
    const chart = echarts.init(container, undefined, { renderer: "canvas" });
    chart.on("finished", () => probe.firstRender());
    chart.setOption({
        animation: false,
        tooltip: {},
        xAxis3D: { type: "value", name: "x" },
        // ECharts GL's z is up: the playground's y (up) goes to z, its z (depth) to y
        yAxis3D: { type: "value", name: "z" },
        zAxis3D: { type: "value", name: "y" },
        grid3D: { viewControl: { projection: "perspective" } },
        series: clusters.map((cluster, index) => ({
            type: "scatter3D",
            name: `Cluster ${"ABC"[index]}`,
            symbolSize: 6,
            itemStyle: { color: COLORS[index] },
            data: Array.from(cluster.x, (x, i) => [
                x,
                cluster.z[i],
                cluster.y[i],
            ]),
        })),
    });
}

export function surface3dEchartsGl(root: HTMLElement, side = 24): void {
    const container = chartFrame(root, "ECharts GL: surface-3d");
    const grid = surfaceGrid(side);
    const chart = echarts.init(container, undefined, { renderer: "canvas" });
    chart.on("finished", () => probe.firstRender());
    chart.setOption({
        animation: false,
        tooltip: {},
        visualMap: {
            show: false,
            min: -3,
            max: 5,
            inRange: { color: ["#ecfdf5", "#065f46"] },
        },
        xAxis3D: { type: "value", name: "x" },
        yAxis3D: { type: "value", name: "z" },
        zAxis3D: { type: "value", name: "height" },
        grid3D: { viewControl: { projection: "perspective" } },
        series: [
            {
                type: "surface",
                data: Array.from(grid.x, (x, i) => [x, grid.z[i], grid.y[i]]),
                shading: "lambert",
            },
        ],
    });
}
