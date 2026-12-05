// Q7 (docs/plan.md): `scatter-1m`, 1 M clustered points on the Fragiola canvas beside ECharts
// (large mode) and uPlot (faceted mode), each interaction unthrottled and at 4× CPU, plus the
// hit-testing per pointer move. A report only: docs/reports/data/scatter-1m.json, never a gate
// (AGENTS.md rule 8).
import { test } from "@playwright/test";
import { BASELINE, PLAYGROUND } from "../ports.ts";
import { chartOf, compare, plotOf } from "./compare.ts";
import { hitTest, inPage } from "./in-page.ts";
import { writeReport } from "./report.ts";

test("perf: scatter-1m, Fragiola canvas beside ECharts and uPlot", async ({
    page,
    browser,
}) => {
    test.setTimeout(90 * 60_000);
    const hit: Record<string, unknown> = {};
    const url = `${PLAYGROUND}/scatter-1m`;
    const runs = await compare(browser, page, {
        renderers: [
            { renderer: "fragiola-canvas", url, target: plotOf },
            {
                renderer: "echarts",
                url: `${BASELINE}/echarts/scatter-1m`,
                target: chartOf,
            },
            {
                renderer: "uplot",
                url: `${BASELINE}/uplot/scatter-1m`,
                target: chartOf,
            },
        ],
        extra: async (current, cpuThrottling) => {
            hit[`${cpuThrottling}x`] = await inPage(
                current,
                url,
                cpuThrottling,
                (p) => hitTest(p),
            );
        },
    });
    writeReport("scatter-1m", browser, runs, { hitTest: hit });
});
