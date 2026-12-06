// Q8 baselines in ECharts 6 (canvas): `candles-1m` (the playground's seeded one-minute bars, a
// candlestick series with ECharts' large mode and a volume bar series on a second grid, both
// zoomed and panned by one `inside` data zoom) and the hourly heatmap of `heatmap-gallery`
// (a visual map over the sequential ramp). Configured from ECharts' documented options; nothing
// here is copied into packages/*.
import { ohlcBars } from "@poc/datasets";
import * as echarts from "echarts";
import { chartFrame } from "../kit/chart-frame.ts";
import { probe } from "../kit/probe.ts";

export function candlesEcharts(root: HTMLElement, count = 1_000_000): void {
    const container = chartFrame(
        root,
        `ECharts: candles-${count >= 1_000_000 ? `${count / 1_000_000}m` : count}`,
    );
    const bars = ohlcBars({ bars: count, seed: 5 });
    // ECharts' candlestick rows: [open, close, low, high]
    const rows = new Array<number[]>(count);
    const volume = new Array<number>(count);
    for (let i = 0; i < count; i++) {
        rows[i] = [
            bars.fields.open[i] as number,
            bars.y[i] as number,
            bars.fields.low[i] as number,
            bars.fields.high[i] as number,
        ];
        volume[i] = bars.fields.volume[i] as number;
    }
    const chart = echarts.init(container, undefined, { renderer: "canvas" });
    chart.on("finished", () => probe.firstRender());
    chart.setOption({
        animation: false,
        tooltip: { trigger: "axis", axisPointer: { type: "cross" } },
        grid: [
            { left: 56, right: 12, top: 8, height: "68%" },
            { left: 56, right: 12, top: "78%", bottom: 28 },
        ],
        xAxis: [
            {
                type: "category",
                gridIndex: 0,
                data: Array.from(bars.x),
                boundaryGap: true,
                axisLabel: { show: false },
            },
            {
                type: "category",
                gridIndex: 1,
                data: Array.from(bars.x),
                boundaryGap: true,
            },
        ],
        yAxis: [
            { scale: true, gridIndex: 0 },
            { scale: true, gridIndex: 1, splitNumber: 2 },
        ],
        dataZoom: [{ type: "inside", xAxisIndex: [0, 1], start: 0, end: 100 }],
        series: [
            {
                type: "candlestick",
                large: true,
                largeThreshold: 600,
                data: rows,
                xAxisIndex: 0,
                yAxisIndex: 0,
                itemStyle: {
                    color: "#059669",
                    color0: "#db2777",
                    borderColor: "#059669",
                    borderColor0: "#db2777",
                },
            },
            {
                type: "bar",
                large: true,
                data: volume,
                xAxisIndex: 1,
                yAxisIndex: 1,
                itemStyle: { color: "#94a3b8" },
            },
        ],
    });
}

export function heatmapEcharts(root: HTMLElement): void {
    const container = chartFrame(root, "ECharts: heatmap");
    const DAY = 86_400_000;
    const start = Date.UTC(2026, 0, 1);
    const cells: [number, number, number][] = [];
    let seed = 17;
    const next = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4_294_967_296;
    };
    for (let day = 0; day < 365; day++) {
        const weekday = new Date(start + day * DAY).getUTCDay();
        const weekend = weekday === 0 || weekday === 6 ? 0.5 : 1;
        for (let hour = 0; hour < 24; hour++) {
            const rhythm =
                Math.exp(-((hour - 14) ** 2) / 18) +
                0.4 * Math.exp(-((hour - 20) ** 2) / 6);
            cells.push([
                day,
                hour,
                Math.round(200 * rhythm * weekend + next() * 24),
            ]);
        }
    }
    const chart = echarts.init(container, undefined, { renderer: "canvas" });
    chart.on("finished", () => probe.firstRender());
    chart.setOption({
        animation: false,
        tooltip: {},
        grid: { left: 40, right: 12, top: 8, bottom: 60 },
        xAxis: {
            type: "category",
            data: Array.from({ length: 365 }, (_, day) => day),
        },
        yAxis: {
            type: "category",
            data: Array.from({ length: 24 }, (_, hour) => `${hour}:00`),
        },
        visualMap: {
            min: 0,
            max: 260,
            calculable: false,
            orient: "horizontal",
            left: "center",
            bottom: 0,
            inRange: { color: ["#eff6ff", "#93c5fd", "#2563eb", "#1e3a8a"] },
        },
        dataZoom: [{ type: "inside", xAxisIndex: 0 }],
        series: [{ type: "heatmap", data: cells, progressive: 5000 }],
    });
}
