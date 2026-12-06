// Q8 (docs/plan.md): the financial family at volume, `candles-1m` (one million bars aggregated
// per pixel column, canvas marks painter) beside ECharts (candlestick large mode) and uPlot (bars
// drawn in its draw hook), every interaction unthrottled and at 4× CPU; and the hourly heatmap
// beside ECharts'. A report only: docs/reports/data/candles-1m.json and heatmap.json, never a
// gate (AGENTS.md rule 8).
import { test } from "@playwright/test";
import { BASELINE, PLAYGROUND } from "../ports.ts";
import { chartOf, compare, plotOf } from "./compare.ts";
import { writeReport } from "./report.ts";

test("perf: candles-1m, Fragiola canvas beside ECharts and uPlot", async ({
    page,
    browser,
}) => {
    test.setTimeout(45 * 60_000);
    const runs = await compare(browser, page, {
        renderers: [
            {
                renderer: "fragiola-canvas",
                url: `${PLAYGROUND}/candles-1m`,
                target: plotOf,
            },
            {
                renderer: "echarts",
                url: `${BASELINE}/echarts/candles-1m`,
                target: chartOf,
            },
            {
                renderer: "uplot",
                url: `${BASELINE}/uplot/candles-1m`,
                target: chartOf,
            },
        ],
    });
    await writeReport("candles-1m", browser, runs);
});

test("perf: heatmap, Fragiola canvas beside ECharts", async ({
    page,
    browser,
}) => {
    test.setTimeout(30 * 60_000);
    const runs = await compare(browser, page, {
        renderers: [
            {
                renderer: "fragiola-canvas",
                url: `${PLAYGROUND}/heatmap-gallery`,
                target: (current) =>
                    current
                        .getByTestId("chart-heatmap")
                        .locator('[data-chart-part="plot"]'),
            },
            {
                renderer: "echarts",
                url: `${BASELINE}/echarts/heatmap`,
                target: chartOf,
            },
        ],
    });
    await writeReport("heatmap", browser, runs);
});
