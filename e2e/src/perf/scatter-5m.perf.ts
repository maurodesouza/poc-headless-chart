// Q7 (docs/plan.md): `scatter-5m`, 5 M clustered points with the Fragiola WebGL painter (and,
// for "which renderer when", the canvas and worker painters) beside ECharts GL (`scatterGL`) and
// ECharts' canvas (large mode, progressive), each interaction unthrottled and at 4× CPU, plus the
// hit-testing per pointer move. uPlot is left out: it drew 1 M points at under a frame a second.
// On a software rasterizer (headless Chromium's SwiftShader) the WebGL renderers of both sides
// are left out (decision 68; `PERF_SOFTWARE_WEBGL=1` keeps them); `pnpm perf:gpu` runs them on the
// machine's GPU. A report only: docs/reports/data/scatter-5m.json, never a gate (AGENTS.md rule 8).
import { test } from "@playwright/test";
import { BASELINE, PLAYGROUND } from "../ports.ts";
import { chartOf, compare, plotOf, type Renderer } from "./compare.ts";
import { withoutSoftwareWebgl } from "./gpu.ts";
import { hitTest, inPage } from "./in-page.ts";
import { compareLoads } from "./load.ts";
import { writeReport } from "./report.ts";

test("perf: scatter-5m, Fragiola WebGL beside ECharts GL and ECharts", async ({
    page,
    browser,
}) => {
    test.setTimeout(120 * 60_000);
    const hit: Record<string, unknown> = {};
    const url = `${PLAYGROUND}/scatter-5m`;
    const all: Renderer[] = [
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
            renderer: "fragiola-worker",
            url: `${url}?renderer=worker`,
            target: plotOf,
        },
        {
            renderer: "echarts-gl",
            url: `${BASELINE}/echarts-gl/scatter-5m`,
            target: chartOf,
        },
        {
            renderer: "echarts",
            url: `${BASELINE}/echarts/scatter-5m`,
            target: chartOf,
        },
    ];
    // software WebGL on both sides is left out of the CPU runs (decision 68)
    const { renderers, skipped } = await withoutSoftwareWebgl(browser, all);
    const runs = await compare(browser, page, {
        renderers,
        // the load goes on past the first render (uploads, chunks, indexes): a quiet page first
        settle: true,
        extra: async (current, cpuThrottling) => {
            const on = skipped.length > 0 ? "canvas" : "webgl";
            hit[`${cpuThrottling}x`] = await inPage(
                current,
                `${url}?renderer=${on}`,
                cpuThrottling,
                (p) => hitTest(p),
            );
            hit.page = `fragiola-${on}`;
        },
    });
    const loads = await compareLoads(page, renderers);
    await writeReport("scatter-5m", browser, runs, {
        skipped,
        hitTest: hit,
        loads,
    });
});
