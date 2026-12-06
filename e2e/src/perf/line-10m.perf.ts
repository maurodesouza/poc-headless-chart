// Q7 (docs/plan.md): `line-10m`, 10 walks of 1 M points, in the Fragiola SVG and canvas renderers
// beside ECharts and uPlot on the same data, each interaction unthrottled and at 4× CPU. A report
// only: docs/reports/data/line-10m.json, never a gate (AGENTS.md rule 8).
import { test } from "@playwright/test";
import { BASELINE, PLAYGROUND } from "../ports.ts";
import { chartOf, compare, plotOf } from "./compare.ts";
import { writeReport } from "./report.ts";

test("perf: line-10m, Fragiola SVG and canvas beside ECharts and uPlot", async ({
    page,
    browser,
}) => {
    test.setTimeout(90 * 60_000);
    const runs = await compare(browser, page, {
        renderers: [
            {
                renderer: "fragiola-svg",
                url: `${PLAYGROUND}/line-10m?renderer=svg`,
                target: plotOf,
            },
            {
                renderer: "fragiola-canvas",
                url: `${PLAYGROUND}/line-10m?renderer=canvas`,
                target: plotOf,
            },
            {
                renderer: "echarts",
                url: `${BASELINE}/echarts/line-10m`,
                target: chartOf,
            },
            {
                renderer: "uplot",
                url: `${BASELINE}/uplot/line-10m`,
                target: chartOf,
            },
        ],
        panZoomNotches: 15,
    });
    await writeReport("line-10m", browser, runs);
});
