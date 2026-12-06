// Q1 and Q7 (docs/plan.md): `line-1m` in the Fragiola renderer (SVG through React) beside ECharts
// and uPlot on the same data, each interaction unthrottled and at 4× CPU. A report only:
// docs/reports/data/line-1m.json, never a gate (AGENTS.md rule 8).
import { test } from "@playwright/test";
import { BASELINE, PLAYGROUND } from "../ports.ts";
import { chartOf, compare, plotOf } from "./compare.ts";
import { writeReport } from "./report.ts";

test("perf: line-1m, Fragiola beside ECharts and uPlot", async ({
    page,
    browser,
}) => {
    test.setTimeout(60 * 60_000);
    const runs = await compare(browser, page, {
        renderers: [
            {
                renderer: "fragiola-svg",
                url: `${PLAYGROUND}/line-1m`,
                target: plotOf,
            },
            {
                renderer: "echarts",
                url: `${BASELINE}/echarts/line-1m`,
                target: chartOf,
            },
            {
                renderer: "uplot",
                url: `${BASELINE}/uplot/line-1m`,
                target: chartOf,
            },
        ],
        panZoomNotches: 15,
    });
    await writeReport("line-1m", browser, runs);
});
