// Q8 baselines for the geographic family in ECharts 6 (canvas): the world choropleth (a `map`
// series over the registered Natural Earth countries, a continuous visual map over log10 of the
// GDP per person, `roam` for zoom and pan) and 100 000 points on the map (a `geo` component with
// a `scatter` series in large mode). ECharts' geo is its own lon/lat plane (no Equal Earth):
// the pages compare the work, not the projection. Configured from ECharts' documented options;
// nothing here is copied into packages/*.
import { geoPoints, worldCountries } from "@poc/datasets";
import * as echarts from "echarts";
import { chartFrame } from "../kit/chart-frame.ts";
import { probe } from "../kit/probe.ts";

let registered = false;
function registerWorld(): void {
    if (registered) return;
    const world = worldCountries();
    echarts.registerMap("world", {
        type: "FeatureCollection",
        features: world.features.map((feature) => ({
            type: "Feature",
            properties: { name: feature.id },
            geometry: feature.geometry,
        })),
    } as never);
    registered = true;
}

export function choroplethEcharts(root: HTMLElement): void {
    const container = chartFrame(root, "ECharts: world-choropleth");
    registerWorld();
    const data = worldCountries().features.map((feature) => {
        const { population, gdp } = feature.properties;
        return {
            name: feature.id,
            value: population > 0 ? Math.log10((gdp * 1e6) / population) : null,
        };
    });
    const chart = echarts.init(container, undefined, { renderer: "canvas" });
    chart.on("finished", () => probe.firstRender());
    chart.setOption({
        animation: false,
        tooltip: { trigger: "item" },
        visualMap: {
            type: "continuous",
            min: 2,
            max: 5.2,
            inRange: { color: ["#ecfdf5", "#065f46"] },
            calculable: false,
            left: 8,
            bottom: 8,
        },
        series: [
            {
                type: "map",
                map: "world",
                roam: true,
                data,
                emphasis: { label: { show: false } },
                itemStyle: { borderColor: "#fff", borderWidth: 0.5 },
            },
        ],
    });
}

export function mapPointsEcharts(root: HTMLElement, count = 100_000): void {
    const container = chartFrame(root, `ECharts: map-points-${count / 1000}k`);
    registerWorld();
    const points = geoPoints({ count, seed: 21 });
    const flat = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
        flat[2 * i] = points.x[i] as number;
        flat[2 * i + 1] = points.y[i] as number;
    }
    const chart = echarts.init(container, undefined, { renderer: "canvas" });
    chart.on("finished", () => probe.firstRender());
    chart.setOption({
        animation: false,
        tooltip: { trigger: "item" },
        geo: {
            map: "world",
            roam: true,
            itemStyle: { areaColor: "#e2e8f0", borderColor: "#cbd5e1" },
            emphasis: { disabled: true },
        },
        series: [
            {
                type: "scatter",
                coordinateSystem: "geo",
                large: true,
                largeThreshold: 2000,
                symbolSize: 3,
                data: flat,
                dimensions: ["lng", "lat"],
                itemStyle: { color: "#2563eb", opacity: 0.55 },
            },
        ],
    });
}
