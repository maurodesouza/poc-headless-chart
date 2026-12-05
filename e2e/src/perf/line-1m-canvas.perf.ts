// Q2's direct comparison (docs/plan.md): `line-1m` with the lines on a canvas against the same
// chart in SVG (`line-1m`), in one run, each interaction unthrottled and at 4× CPU, with the
// frame split into the core, the canvas paint and React; plus the theme repaint. The ECharts and
// uPlot numbers for this data are in docs/reports/data/line-1m.json. A report only:
// docs/reports/data/line-1m-canvas.json, never a gate (AGENTS.md rule 8).
import { type Locator, type Page, test } from "@playwright/test";
import { PLAYGROUND } from "../ports.ts";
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

/** Zooms into about a tenth of the range first, so a drag has room to pan. */
async function zoomIn(page: Page, target: Locator) {
    const box = await target.boundingBox();
    if (!box) throw new Error("no target box");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    for (let notch = 0; notch < 15; notch++) {
        await page.mouse.wheel(0, -100);
        await page.waitForTimeout(50);
    }
}

const plotOf = (page: Page) =>
    page.getByTestId("chart").locator('[data-chart-part="plot"]');

const RENDERERS: readonly Omit<PerfCase, "interaction" | "durationMs">[] = [
    {
        renderer: "fragiola-canvas",
        url: `${PLAYGROUND}/line-1m-canvas`,
        target: plotOf,
    },
    {
        renderer: "fragiola-svg",
        url: `${PLAYGROUND}/line-1m`,
        target: plotOf,
    },
];

test("perf: line-1m on canvas beside line-1m in SVG", async ({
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
        const url = `${PLAYGROUND}/line-1m-canvas`;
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
    writeReport("line-1m-canvas", browser, runs, {
        hitTest: hit,
        themeRepaint: theme,
    });
});
