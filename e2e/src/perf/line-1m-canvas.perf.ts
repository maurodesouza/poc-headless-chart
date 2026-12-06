// Q2 (docs/plan.md): `line-1m` with the lines on a canvas against the same chart in SVG
// (`line-1m`), in one run, each interaction unthrottled and at 4× CPU, with the frame split into
// the core, the canvas paint and React, and the trace's raster and compositor work; plus the theme
// repaint. The ECharts and uPlot numbers for this data are in docs/reports/data/line-1m.json. A
// report only: docs/reports/data/line-1m-canvas.json, never a gate (AGENTS.md rule 8).
import { test } from "@playwright/test";
import { PLAYGROUND } from "../ports.ts";
import { compare, plotOf } from "./compare.ts";
import { hitTest, inPage, themeRepaint } from "./in-page.ts";
import { writeReport } from "./report.ts";

test("perf: line-1m on canvas beside line-1m in SVG", async ({
    page,
    browser,
}) => {
    test.setTimeout(60 * 60_000);
    const hit: Record<string, unknown> = {};
    const theme: Record<string, unknown> = {};
    const url = `${PLAYGROUND}/line-1m-canvas`;
    const runs = await compare(browser, page, {
        renderers: [
            { renderer: "fragiola-canvas", url, target: plotOf },
            {
                renderer: "fragiola-svg",
                url: `${PLAYGROUND}/line-1m`,
                target: plotOf,
            },
        ],
        panZoomNotches: 15,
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
    await writeReport("line-1m-canvas", browser, runs, {
        hitTest: hit,
        themeRepaint: theme,
    });
});
