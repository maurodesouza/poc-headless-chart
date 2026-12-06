// Q8 (docs/plan.md): the 3D family on WebGL, `scatter-3d` (1 500 points) and `surface-3d` (a 24 ×
// 24 grid) beside ECharts GL's `scatter3D` and `surface`: the first render, a drag (an orbit) and
// a wheel zoom, unthrottled and at 4× CPU. WebGL runs on SwiftShader here (decision 39): the
// scenes are kept small and the numbers understate a real GPU. A report only:
// docs/reports/data/scatter-3d.json and surface-3d.json, never a gate (AGENTS.md rule 8).
import { test } from "@playwright/test";
import { BASELINE, PLAYGROUND } from "../ports.ts";
import { chartOf, compare, plotOf } from "./compare.ts";
import { writeReport } from "./report.ts";

for (const scenario of ["scatter-3d", "surface-3d"]) {
    test(`perf: ${scenario}, Fragiola WebGL beside ECharts GL`, async ({
        page,
        browser,
    }) => {
        test.setTimeout(30 * 60_000);
        const runs = await compare(browser, page, {
            interactions: ["drag-pan", "wheel-zoom"],
            renderers: [
                {
                    renderer: "fragiola-webgl",
                    url: `${PLAYGROUND}/${scenario}`,
                    target: plotOf,
                },
                {
                    renderer: "echarts-gl",
                    url: `${BASELINE}/echarts-gl/${scenario}`,
                    target: chartOf,
                },
            ],
        });
        await writeReport(scenario, browser, runs);
    });
}
