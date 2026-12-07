// Q8 (docs/plan.md): the network family at scale, `graph-5k` (5 000 nodes, force layout, canvas
// marks painter, the simulation in a worker since Epic H) beside ECharts' force graph on the same
// seeded graph: the first render, a wheel zoom, a drag and a pointer sweep (hover hit-testing over
// the moving layout), unthrottled and at 4× CPU. A report
// only: docs/reports/data/graph-5k.json, never a gate (AGENTS.md rule 8).
import { test } from "@playwright/test";
import { BASELINE, PLAYGROUND } from "../ports.ts";
import { chartOf, compare, plotOf } from "./compare.ts";
import { writeReport } from "./report.ts";

test("perf: graph-5k, Fragiola canvas beside ECharts", async ({
    page,
    browser,
}) => {
    test.setTimeout(30 * 60_000);
    const runs = await compare(browser, page, {
        renderers: [
            {
                renderer: "fragiola-canvas",
                url: `${PLAYGROUND}/graph-5k`,
                target: plotOf,
            },
            {
                renderer: "echarts",
                url: `${BASELINE}/echarts/graph-5k`,
                target: chartOf,
            },
        ],
    });
    await writeReport("graph-5k", browser, runs);
});
