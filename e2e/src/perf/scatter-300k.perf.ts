// Q2 and Q7 (docs/plan.md): `scatter-300k` on the Fragiola canvas (and, for Q7's "which renderer
// when", its WebGL and worker painters) beside ECharts (large mode) and uPlot (faceted mode), each
// interaction unthrottled and at 4× CPU; plus the core's hit-testing
// per pointer move and the canvas' repaint after a theme switch. A report only:
// docs/reports/data/scatter-300k.json, never a gate (AGENTS.md rule 8).
import { test } from "@playwright/test";
import { BASELINE, PLAYGROUND } from "../ports.ts";
import { chartOf, compare, plotOf, type Renderer } from "./compare.ts";
import { hitTest, inPage, themeRepaint } from "./in-page.ts";
import { compareLoads } from "./load.ts";
import { writeReport } from "./report.ts";

test("perf: scatter-300k, Fragiola canvas beside ECharts and uPlot", async ({
    page,
    browser,
}) => {
    test.setTimeout(60 * 60_000);
    const hit: Record<string, unknown> = {};
    const theme: Record<string, unknown> = {};
    const url = `${PLAYGROUND}/scatter-300k`;
    const renderers: Renderer[] = [
        { renderer: "fragiola-canvas", url, target: plotOf },
        {
            renderer: "fragiola-webgl",
            url: `${url}?renderer=webgl`,
            target: plotOf,
        },
        {
            renderer: "fragiola-worker",
            url: `${url}?renderer=worker`,
            target: plotOf,
        },
        {
            renderer: "echarts",
            url: `${BASELINE}/echarts/scatter-300k`,
            target: chartOf,
        },
        {
            renderer: "uplot",
            url: `${BASELINE}/uplot/scatter-300k`,
            target: chartOf,
        },
    ];
    const runs = await compare(browser, page, {
        renderers,
        extra: async (current, cpuThrottling) => {
            hit[`${cpuThrottling}x`] = await inPage(
                current,
                url,
                cpuThrottling,
                (p) => hitTest(p),
            );
            theme[`${cpuThrottling}x`] = await inPage(
                current,
                url,
                cpuThrottling,
                (p) => themeRepaint(p),
            );
        },
    });
    const loads = await compareLoads(page, renderers);
    await writeReport("scatter-300k", browser, runs, {
        loads,
        hitTest: hit,
        themeRepaint: theme,
    });
});
