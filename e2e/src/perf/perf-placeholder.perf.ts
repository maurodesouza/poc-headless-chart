// The harness on its placeholder (a requestAnimationFrame loop): proves the pipeline end to end.
import { test } from "@playwright/test";
import { PLAYGROUND } from "../ports.ts";
import { compare } from "./compare.ts";
import { writeReport } from "./report.ts";

test("perf: the harness placeholder", async ({ page, browser }) => {
    const runs = await compare(browser, page, {
        renderers: [
            {
                renderer: "placeholder",
                url: `${PLAYGROUND}/perf-placeholder`,
                target: (current) => current.getByTestId("perf-target"),
            },
        ],
        interactions: ["pointer-sweep"],
        durationMs: 2000,
    });
    await writeReport("perf-placeholder", browser, runs);
});
