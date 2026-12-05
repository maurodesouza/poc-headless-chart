// `line-1m-area` (docs/plan.md, Q1): the same chart as areas, Fragiola only. A report only.
import { test } from "@playwright/test";
import { PLAYGROUND } from "../ports.ts";
import { measure, type PerfRun } from "./harness.ts";
import type { Interaction } from "./interactions.ts";
import { REPEATS, THROTTLING, writeReport } from "./report.ts";

const INTERACTIONS: readonly Interaction[] = ["wheel-zoom", "pointer-sweep"];

test("perf: line-1m-area", async ({ page, browser }) => {
    const runs: PerfRun[] = [];
    for (const cpuThrottling of THROTTLING) {
        for (const interaction of INTERACTIONS) {
            for (let repeat = 0; repeat < REPEATS; repeat++) {
                runs.push(
                    await measure(
                        page,
                        {
                            renderer: "fragiola",
                            url: `${PLAYGROUND}/line-1m-area`,
                            target: (current) =>
                                current
                                    .getByTestId("chart")
                                    .locator('[data-chart-part="plot"]'),
                            interaction,
                            durationMs: 5000,
                        },
                        cpuThrottling,
                    ),
                );
            }
        }
    }
    writeReport("line-1m-area", browser, runs);
});
