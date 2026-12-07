// `line-1m-area` (docs/plan.md, Q1): the same chart as areas, beside ECharts' areas (Epic H).
// A report only.
import { test } from "@playwright/test";
import { BASELINE, PLAYGROUND } from "../ports.ts";
import { chartOf, compare, plotOf } from "./compare.ts";
import { writeReport } from "./report.ts";

test("perf: line-1m-area", async ({ page, browser }) => {
    test.setTimeout(30 * 60_000);
    const runs = await compare(browser, page, {
        renderers: [
            {
                renderer: "fragiola-svg",
                url: `${PLAYGROUND}/line-1m-area`,
                target: plotOf,
            },
            {
                renderer: "echarts",
                url: `${BASELINE}/echarts/line-1m-area`,
                target: chartOf,
            },
        ],
    });
    await writeReport("line-1m-area", browser, runs);
});
