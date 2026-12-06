// Q8, the flow family in the built playground: the sankey's nodes walked by column (Up/Down in a
// column, the inline arrows across), > and < along the links, each sentence the app's with the
// flow; hover goes through the ribbon hit test; axe finds nothing.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { PLAYGROUND } from "../ports.ts";

test.describe("sankey", () => {
    test.beforeEach(async ({ page }) => {
        await page.goto(`${PLAYGROUND}/sankey`);
        await expect(
            page.locator('[data-chart-part="mark"][data-part="link"]'),
        ).toHaveCount(15);
    });

    test("columns, then along the links, by keyboard", async ({ page }) => {
        const section = page.getByTestId("chart-sankey");
        const region = section.getByTestId("live-region");
        await section.locator('[data-chart-part="plot"]').focus();
        await page.keyboard.press("ArrowDown");
        await expect(region).toHaveText(
            /^(Coal|Gas|Nuclear|Wind|Solar): \d+ TWh\. 1 of 5\.$/,
        );
        await page.keyboard.press("ArrowRight");
        await expect(region).toHaveText(
            /^(Electricity|Heat): \d+ TWh\. 1 of 2\.$/,
        );
        await page.keyboard.press(">");
        await expect(region).toHaveText(
            /^(Electricity|Heat) to \w+: \d+ TWh\. 1 of \d\.$/,
        );
        await page.keyboard.press(">");
        await expect(region).toHaveText(
            /^(Homes|Industry|Transport|Losses): \d+ TWh\./,
        );
        await page.keyboard.press("Enter");
        await expect(region).toHaveText("1 selected.");
    });

    test("hover a ribbon: its flow in the tooltip", async ({ page }) => {
        const section = page.getByTestId("chart-sankey");
        const link = section.locator(
            '[data-chart-part="mark"][data-part="link"][data-index="12"]',
        );
        const box = await link.boundingBox();
        if (!box) throw new Error("no ribbon");
        // Electricity to Losses (39 TWh) is thick: the middle of its box is on it
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await expect(section.locator('[data-chart-part="tooltip"]')).toHaveText(
            /TWh/,
        );
    });

    test("no axe violation, with a focus and the table open", async ({
        page,
    }) => {
        const section = page.getByTestId("chart-sankey");
        await section.locator('[data-chart-part="plot"]').focus();
        await page.keyboard.press("ArrowDown");
        await section.getByTestId("data-table").locator("summary").click();
        const results = await new AxeBuilder({ page }).analyze();
        expect(results.violations).toEqual([]);
    });
});
