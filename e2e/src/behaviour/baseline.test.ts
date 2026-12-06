import { expect, test } from "@playwright/test";
import { BASELINE } from "../ports.ts";

// The baseline pages only need to render: they are measured, never asserted on (AGENTS.md rule 8).
for (const library of ["echarts", "uplot"]) {
    for (const scenario of ["line-1m", "scatter-300k"]) {
        test(`the ${library} baseline renders ${scenario}`, async ({
            page,
        }) => {
            await page.goto(`${BASELINE}/${library}/${scenario}`);
            await page.waitForFunction(
                () => window.__pocFirstRender !== undefined,
            );
            await expect(
                page.getByTestId("chart").locator("canvas").first(),
            ).toBeVisible();
        });
    }
}

// Epic H: the pages added so every playground scenario has an ECharts counterpart
for (const path of [
    "/echarts/polar",
    "/echarts/stats",
    "/echarts/bars",
    "/echarts/days",
    "/echarts/line-1m-area",
    "/echarts/line-2m",
    "/echarts/synced",
    "/echarts/live-feed",
    "/echarts/walk-5k",
    "/echarts-gl/globe",
]) {
    test(`the baseline renders ${path}`, async ({ page }) => {
        await page.goto(`${BASELINE}${path}`);
        await page.waitForFunction(() => window.__pocFirstRender !== undefined);
        await expect(page.locator("canvas").first()).toBeVisible();
    });
}
