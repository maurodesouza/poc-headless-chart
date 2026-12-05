// Q1's measurements (docs/plan.md): `line-1m` in the Fragiola renderer (SVG through React) beside
// ECharts and uPlot on the same data, each interaction unthrottled and at 4× CPU. A report only:
// docs/reports/data/line-1m.json, never a gate (AGENTS.md rule 8).
import { type Locator, type Page, test } from "@playwright/test";
import { BASELINE, PLAYGROUND } from "../ports.ts";
import { measure, type PerfCase, type PerfRun } from "./harness.ts";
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

const RENDERERS: readonly Omit<PerfCase, "interaction" | "durationMs">[] = [
    {
        renderer: "fragiola",
        url: `${PLAYGROUND}/line-1m`,
        target: (page) =>
            page.getByTestId("chart").locator('[data-chart-part="plot"]'),
    },
    {
        renderer: "echarts",
        url: `${BASELINE}/echarts/line-1m`,
        target: (page) => page.getByTestId("chart"),
    },
    {
        renderer: "uplot",
        url: `${BASELINE}/uplot/line-1m`,
        target: (page) => page.getByTestId("chart"),
    },
];

test("perf: line-1m, Fragiola beside ECharts and uPlot", async ({
    page,
    browser,
}) => {
    const runs: PerfRun[] = [];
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
    }
    writeReport("line-1m", browser, runs);
});
