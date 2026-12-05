// The harness on its placeholder (a requestAnimationFrame loop): proves the pipeline end to end.
import { test } from "@playwright/test";
import { PLAYGROUND } from "../ports.ts";
import { measure, type PerfRun } from "./harness.ts";
import { REPEATS, THROTTLING, writeReport } from "./report.ts";

test("perf: the harness placeholder", async ({ page, browser }) => {
    const runs: PerfRun[] = [];
    for (const cpuThrottling of THROTTLING) {
        for (let repeat = 0; repeat < REPEATS; repeat++) {
            runs.push(
                await measure(
                    page,
                    {
                        renderer: "placeholder",
                        url: `${PLAYGROUND}/perf-placeholder`,
                        target: (current) => current.getByTestId("perf-target"),
                        interaction: "pointer-sweep",
                        durationMs: 2000,
                    },
                    cpuThrottling,
                ),
            );
        }
    }
    writeReport("perf-placeholder", browser, runs);
});
