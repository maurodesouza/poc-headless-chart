// Epic H (#44): every playground scenario the other specs leave out, each beside its ECharts or
// ECharts GL page: the first render, then a wheel zoom, a drag pan and a pointer sweep where the
// chart has them (the polar, hierarchy, flow and band-only bar charts have no zoom axis: hover
// only), unthrottled and at 4× CPU. A gallery is measured on its first chart; its baseline page
// draws the same set. The hidden harness pages (contract-bare, contract-families,
// pipeline-shapes, perf-placeholder) have no counterpart and are not compared. A report only:
// docs/reports/data/<scenario>.json, never a gate (AGENTS.md rule 8).
import { type Locator, type Page, test } from "@playwright/test";
import { BASELINE, PLAYGROUND } from "../ports.ts";
import { ALL_INTERACTIONS, chartOf, compare, plotOf } from "./compare.ts";
import type { Interaction } from "./interactions.ts";
import { writeReport } from "./report.ts";

/** The plot of the chart whose card (or root) has this test id. */
const plotIn =
    (testId: string) =>
    (page: Page): Locator =>
        page.getByTestId(testId).locator('[data-chart-part="plot"]').first();
const byTestId =
    (testId: string) =>
    (page: Page): Locator =>
        page.getByTestId(testId);

interface MatrixEntry {
    readonly scenario: string;
    /** the Fragiola renderer's name in the report */
    readonly renderer: string;
    readonly target: (page: Page) => Locator;
    readonly baseline: string;
    readonly baselineRenderer?: string;
    readonly baselineTarget?: (page: Page) => Locator;
    readonly interactions?: readonly Interaction[];
}

const HOVER: readonly Interaction[] = ["pointer-sweep"];

const MATRIX: readonly MatrixEntry[] = [
    {
        scenario: "polar-gallery",
        renderer: "fragiola-svg",
        target: plotIn("chart-pie"),
        baseline: "/echarts/polar",
        baselineTarget: byTestId("chart-pie"),
        interactions: HOVER,
    },
    {
        scenario: "stats-gallery",
        renderer: "fragiola-svg",
        target: plotIn("chart-histogram"),
        baseline: "/echarts/stats",
        baselineTarget: byTestId("chart-histogram"),
    },
    {
        scenario: "bars-composition",
        renderer: "fragiola-svg",
        target: plotIn("bars-grouped"),
        baseline: "/echarts/bars",
        baselineTarget: byTestId("bars-grouped"),
        interactions: HOVER,
    },
    {
        scenario: "hierarchy-gallery",
        renderer: "fragiola-svg",
        target: plotIn("chart-treemap"),
        baseline: "/echarts/treemap",
        interactions: HOVER,
    },
    {
        scenario: "sankey",
        renderer: "fragiola-svg",
        target: plotIn("chart-sankey"),
        baseline: "/echarts/sankey",
        interactions: HOVER,
    },
    {
        scenario: "globe",
        renderer: "fragiola-svg",
        target: plotIn("chart-globe"),
        baseline: "/echarts-gl/globe",
        baselineRenderer: "echarts-gl",
    },
    {
        scenario: "a11y-line",
        renderer: "fragiola-svg",
        target: plotOf,
        baseline: "/echarts/days",
    },
    {
        scenario: "a11y-scatter",
        renderer: "fragiola-canvas",
        target: plotOf,
        baseline: "/echarts/scatter-300k",
    },
    {
        scenario: "ai-driven",
        renderer: "fragiola-svg",
        target: plotOf,
        baseline: "/echarts/days",
    },
    {
        scenario: "cross-filter",
        renderer: "fragiola-svg",
        target: plotOf,
        baseline: "/echarts/days",
    },
    {
        scenario: "undo",
        renderer: "fragiola-svg",
        target: plotOf,
        baseline: "/echarts/days",
    },
    {
        scenario: "url-state",
        renderer: "fragiola-svg",
        target: plotOf,
        baseline: "/echarts/days",
    },
    {
        scenario: "custom-render",
        renderer: "fragiola-svg",
        target: plotOf,
        baseline: "/echarts/line-2m",
    },
    {
        scenario: "synced-charts",
        renderer: "fragiola-svg",
        target: plotIn("chart-0"),
        baseline: "/echarts/synced",
        baselineTarget: byTestId("chart-0"),
    },
    {
        scenario: "live-feed",
        renderer: "fragiola-svg",
        target: plotOf,
        baseline: "/echarts/live-feed",
    },
    {
        scenario: "scatter-1m-worker",
        renderer: "fragiola-worker",
        target: plotOf,
        baseline: "/echarts/scatter-1m",
    },
    {
        scenario: "hybrid-alignment",
        renderer: "fragiola-canvas",
        target: plotOf,
        baseline: "/echarts/walk-5k",
    },
];

for (const entry of MATRIX) {
    test(`perf: ${entry.scenario}, Fragiola beside ECharts`, async ({
        page,
        browser,
    }) => {
        test.setTimeout(45 * 60_000);
        const runs = await compare(browser, page, {
            interactions: entry.interactions ?? ALL_INTERACTIONS,
            renderers: [
                {
                    renderer: entry.renderer,
                    url: `${PLAYGROUND}/${entry.scenario}`,
                    target: entry.target,
                },
                {
                    renderer: entry.baselineRenderer ?? "echarts",
                    url: `${BASELINE}${entry.baseline}`,
                    target: entry.baselineTarget ?? chartOf,
                },
            ],
        });
        await writeReport(entry.scenario, browser, runs);
    });
}
