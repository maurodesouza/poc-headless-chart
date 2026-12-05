// Q2's measurements (docs/plan.md): `scatter-300k` on the Fragiola canvas beside ECharts (large
// mode) and uPlot (faceted mode), each interaction unthrottled and at 4× CPU; plus the core's
// hit-testing per pointer move and the canvas' repaint after a theme switch. A report only:
// docs/reports/data/scatter-300k.json, never a gate (AGENTS.md rule 8).
import { type Locator, type Page, test } from "@playwright/test";
import { BASELINE, PLAYGROUND } from "../ports.ts";
import { measure, type PerfCase, type PerfRun } from "./harness.ts";
import { hitTest, inPage, themeRepaint } from "./in-page.ts";
import type { Interaction } from "./interactions.ts";
import { REPEATS, THROTTLING, writeReport } from "./report.ts";

const DURATION_MS = 5000;
const INTERACTIONS: readonly Interaction[] = [
    "wheel-zoom",
    "drag-pan",
    "pointer-sweep",
];

/** Zooms into about a third of the range first, so a drag has room to pan. */
async function zoomIn(page: Page, target: Locator) {
    const box = await target.boundingBox();
    if (!box) throw new Error("no target box");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    for (let notch = 0; notch < 8; notch++) {
        await page.mouse.wheel(0, -100);
        await page.waitForTimeout(50);
    }
}

const RENDERERS: readonly Omit<PerfCase, "interaction" | "durationMs">[] = [
    {
        renderer: "fragiola-canvas",
        url: `${PLAYGROUND}/scatter-300k`,
        target: (page) =>
            page.getByTestId("chart").locator('[data-chart-part="plot"]'),
    },
    {
        renderer: "echarts",
        url: `${BASELINE}/echarts/scatter-300k`,
        target: (page) => page.getByTestId("chart"),
    },
    {
        renderer: "uplot",
        url: `${BASELINE}/uplot/scatter-300k`,
        target: (page) => page.getByTestId("chart"),
    },
];

test("perf: scatter-300k, Fragiola canvas beside ECharts and uPlot", async ({
    page,
    browser,
}) => {
    const runs: PerfRun[] = [];
    const hit: Record<string, unknown> = {};
    const theme: Record<string, unknown> = {};
    for (const cpuThrottling of THROTTLING) {
        for (const renderer of RENDERERS) {
            for (const interaction of INTERACTIONS) {
                for (let repeat = 0; repeat < REPEATS; repeat++) {
                    runs.push(
                        await measure(
                            page,
                            {
                                ...renderer,
                                interaction,
                                durationMs: DURATION_MS,
                                ...(interaction === "drag-pan"
                                    ? { prepare: zoomIn }
                                    : {}),
                            },
                            cpuThrottling,
                        ),
                    );
                }
            }
        }
        const url = `${PLAYGROUND}/scatter-300k`;
        hit[`${cpuThrottling}x`] = await inPage(page, url, cpuThrottling, (p) =>
            hitTest(p),
        );
        theme[`${cpuThrottling}x`] = await inPage(
            page,
            url,
            cpuThrottling,
            (p) => themeRepaint(p),
        );
    }
    writeReport("scatter-300k", browser, runs, {
        hitTest: hit,
        themeRepaint: theme,
    });
});
