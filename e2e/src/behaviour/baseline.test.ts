import { expect, test } from "@playwright/test";
import { BASELINE } from "../ports.ts";

// The baseline pages only need to render: they are measured, never asserted on (AGENTS.md rule 8).
for (const library of ["echarts", "uplot"]) {
    test(`the ${library} baseline renders line-1m`, async ({ page }) => {
        await page.goto(`${BASELINE}/${library}/line-1m`);
        await page.waitForFunction(() => window.__pocFirstRender !== undefined);
        await expect(
            page.getByTestId("chart").locator("canvas").first(),
        ).toBeVisible();
    });
}
