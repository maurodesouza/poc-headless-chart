// `line-1m-area` (docs/plan.md, Q1): the same chart as areas, Fragiola only. A report only.
import { test } from "@playwright/test";
import { PLAYGROUND } from "../ports.ts";
import { compare, plotOf } from "./compare.ts";
import { writeReport } from "./report.ts";

test("perf: line-1m-area", async ({ page, browser }) => {
    test.setTimeout(30 * 60_000);
    const runs = await compare(browser, page, {
        renderers: [
            {
                renderer: "fragiola-svg",
                url: `${PLAYGROUND}/line-1m-area`,
                target: plotOf,
            },
        ],
        interactions: ["wheel-zoom", "pointer-sweep"],
    });
    await writeReport("line-1m-area", browser, runs);
});
