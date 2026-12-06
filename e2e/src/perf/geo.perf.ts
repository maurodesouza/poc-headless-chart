// Q8 (docs/plan.md): the geographic family, `world-choropleth` (177 countries in SVG, Equal Earth,
// simplified per zoom level) beside ECharts' `map` series, and `map-points-100k` (canvas marks
// painter) beside ECharts' geo scatter in large mode: the first render, a wheel zoom, a drag pan
// and a pointer sweep, unthrottled and at 4× CPU. A report only: docs/reports/data/
// world-choropleth.json and map-points-100k.json, never a gate (AGENTS.md rule 8).
import { test } from "@playwright/test";
import { BASELINE, PLAYGROUND } from "../ports.ts";
import { chartOf, compare, plotOf } from "./compare.ts";
import { writeReport } from "./report.ts";

test("perf: world-choropleth, Fragiola SVG beside ECharts", async ({
    page,
    browser,
}) => {
    test.setTimeout(30 * 60_000);
    const runs = await compare(browser, page, {
        renderers: [
            {
                renderer: "fragiola-svg",
                url: `${PLAYGROUND}/world-choropleth`,
                target: plotOf,
            },
            {
                renderer: "echarts",
                url: `${BASELINE}/echarts/world-choropleth`,
                target: chartOf,
            },
        ],
    });
    await writeReport("world-choropleth", browser, runs);
});

test("perf: map-points-100k, Fragiola canvas beside ECharts", async ({
    page,
    browser,
}) => {
    test.setTimeout(40 * 60_000);
    const runs = await compare(browser, page, {
        renderers: [
            {
                renderer: "fragiola-canvas",
                url: `${PLAYGROUND}/map-points-100k`,
                target: plotOf,
            },
            {
                renderer: "echarts",
                url: `${BASELINE}/echarts/map-points-100k`,
                target: chartOf,
            },
        ],
    });
    await writeReport("map-points-100k", browser, runs);
});
