// Q7 (docs/plan.md): `scatter-10m`, 10 M clustered points with the Fragiola WebGL painter (and,
// for "which renderer when", the canvas painter) beside ECharts GL (`scatterGL`) and
// ECharts' canvas (large mode, progressive), each interaction unthrottled and at 4× CPU, plus the
// hit-testing per pointer move. uPlot is left out: it drew 1 M points at under a frame a second.
// WebGL runs on headless Chromium's software rasterizer (SwiftShader) for every library alike. A
// report only: docs/reports/data/scatter-10m.json, never a gate (AGENTS.md rule 8).
import { test } from "@playwright/test";
import { BASELINE, PLAYGROUND } from "../ports.ts";
import { chartOf, compare, plotOf, type Renderer } from "./compare.ts";
import { hitTest, inPage } from "./in-page.ts";
import { compareLoads } from "./load.ts";
import { writeReport } from "./report.ts";

test("perf: scatter-10m, Fragiola WebGL beside ECharts GL and ECharts", async ({
    page,
    browser,
}) => {
    test.setTimeout(120 * 60_000);
    const hit: Record<string, unknown> = {};
    const url = `${PLAYGROUND}/scatter-10m`;
    const renderers: Renderer[] = [
        {
            renderer: "fragiola-webgl",
            url: `${url}?renderer=webgl`,
            target: plotOf,
        },
        {
            renderer: "fragiola-canvas",
            url: `${url}?renderer=canvas`,
            target: plotOf,
        },
        {
            renderer: "echarts-gl",
            url: `${BASELINE}/echarts-gl/scatter-10m`,
            target: chartOf,
        },
        {
            renderer: "echarts",
            url: `${BASELINE}/echarts/scatter-10m`,
            target: chartOf,
        },
    ];
    const runs = await compare(browser, page, {
        renderers,
        // the load goes on past the first render (uploads, chunks, indexes): a quiet page first
        settle: true,
        extra: async (current, cpuThrottling) => {
            hit[`${cpuThrottling}x`] = await inPage(
                current,
                `${url}?renderer=webgl`,
                cpuThrottling,
                (p) => hitTest(p),
            );
        },
    });
    const loads = await compareLoads(page, renderers);
    await writeReport("scatter-10m", browser, runs, { hitTest: hit, loads });
});
