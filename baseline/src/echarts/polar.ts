// Q8 baseline: the polar gallery in ECharts 6 (canvas), the playground's six charts on the same
// constants: a pie, a donut, a radar of two teams, a gauge, stacked polar bars and a rose
// (Nightingale). Configured from ECharts' documented options; nothing here is copied into
// packages/*.
import * as echarts from "echarts";
import { allFinished, galleryFrame } from "../kit/chart-frame.ts";
import { probe } from "../kit/probe.ts";

const BROWSERS = ["Chromium", "Safari", "Firefox", "Edge", "Other"];
const BROWSER_SHARE = [64.2, 18.6, 6.4, 5.3, 5.5];
const TEAMS = ["Speed", "Power", "Range", "Defence", "Stamina", "Skill"];
const TEAM_A = [80, 62, 74, 55, 90, 70];
const TEAM_B = [55, 88, 60, 82, 64, 76];
const MONTHS = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
];
const RAIN = [98, 76, 64, 58, 41, 20, 8, 10, 32, 79, 112, 120];
const WIND_N = [12, 9, 14, 10, 8, 6, 5, 6, 9, 11, 13, 15];
const WIND_S = [6, 8, 7, 9, 10, 12, 14, 13, 9, 7, 6, 5];

export function polarEcharts(root: HTMLElement): void {
    const ids = ["pie", "donut", "radar", "gauge", "polar-bars", "rose"];
    const containers = galleryFrame(root, "ECharts: polar gallery", ids);
    const finished = allFinished(ids.length, () => probe.firstRender());
    const shares = BROWSERS.map((name, i) => ({
        name,
        value: BROWSER_SHARE[i],
    }));
    const options: Record<string, echarts.EChartsCoreOption> = {
        pie: {
            series: [{ type: "pie", radius: "80%", data: shares }],
        },
        donut: {
            series: [{ type: "pie", radius: ["48%", "80%"], data: shares }],
        },
        radar: {
            radar: {
                indicator: TEAMS.map((name) => ({ name, max: 100 })),
                splitNumber: 5,
            },
            series: [
                {
                    type: "radar",
                    data: [
                        { name: "Team A", value: TEAM_A },
                        { name: "Team B", value: TEAM_B },
                    ],
                },
            ],
        },
        gauge: {
            series: [
                {
                    type: "gauge",
                    max: 100,
                    axisLine: {
                        lineStyle: {
                            color: [
                                [0.6, "#059669"],
                                [0.85, "#d97706"],
                                [1, "#dc2626"],
                            ],
                        },
                    },
                    data: [{ value: 72, name: "Score" }],
                },
            ],
        },
        "polar-bars": {
            polar: {},
            angleAxis: { type: "category", data: MONTHS },
            radiusAxis: {},
            series: [
                {
                    type: "bar",
                    coordinateSystem: "polar",
                    stack: "wind",
                    name: "North",
                    data: WIND_N,
                },
                {
                    type: "bar",
                    coordinateSystem: "polar",
                    stack: "wind",
                    name: "South",
                    data: WIND_S,
                },
            ],
        },
        rose: {
            series: [
                {
                    type: "pie",
                    roseType: "area",
                    radius: ["8%", "80%"],
                    data: MONTHS.map((name, i) => ({ name, value: RAIN[i] })),
                },
            ],
        },
    };
    ids.forEach((id, index) => {
        const chart = echarts.init(
            containers[index] as HTMLElement,
            undefined,
            {
                renderer: "canvas",
            },
        );
        let first = true;
        chart.on("finished", () => {
            if (!first) return;
            first = false;
            finished();
        });
        chart.setOption({
            animation: false,
            tooltip: { trigger: "item" },
            ...options[id],
        });
    });
}
