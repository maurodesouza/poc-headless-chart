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
