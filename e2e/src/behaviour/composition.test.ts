import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { PLAYGROUND } from "../ports.ts";

test.describe("bars-composition", () => {
    test("draws grouped and stacked bars, with no axe violation in either theme", async ({
        page,
    }) => {
        await page.emulateMedia({ colorScheme: "light" });
        await page.goto(`${PLAYGROUND}/bars-composition`);
        const grouped = page.getByTestId("bars-grouped");
        const stacked = page.getByTestId("bars-stacked");
        await expect(grouped.locator('[data-chart-part="bar"]')).toHaveCount(
            36,
        );
        await expect(stacked.locator('[data-chart-part="bar"]')).toHaveCount(
            36,
        );
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual(
            [],
        );
        await page.emulateMedia({ colorScheme: "dark" });
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual(
            [],
        );
    });

    test("marks the hovered and the clicked bar through data-*", async ({
        page,
    }) => {
        await page.goto(`${PLAYGROUND}/bars-composition`);
        const bar = page
            .getByTestId("bars-grouped")
            .locator('[data-chart-part="bar"]')
            .nth(4);
        await expect(bar).toBeAttached();
        const box = await bar.boundingBox();
        if (!box) throw new Error("no bar box");
        await page.mouse.move(box.x + box.width / 2, box.y + box.height - 2);
        await expect(bar).toHaveAttribute("data-hovered", "");
        await page.mouse.down();
        await page.mouse.up();
        await expect(bar).toHaveAttribute("data-selected", "");
    });
});

test.describe("custom-render", () => {
    test("re-composes the chart: dashed forecast, tooltip as an aside, hook-fed readout", async ({
        page,
    }) => {
        await page.goto(`${PLAYGROUND}/custom-render`);
        const root = page.getByTestId("chart");
        const forecast = root.locator(
            '[data-series-id="walk-2"][data-chart-part="line"]',
        );
        await expect(forecast).toHaveAttribute("d", /^M/);
        expect(
            await forecast.evaluate(
                (path) => getComputedStyle(path).strokeDasharray,
            ),
        ).not.toBe("none");
        await expect(
            root
                .locator('[data-month-start][data-chart-part="axis-tick"]')
                .first(),
        ).toBeAttached();

        const box = await root
            .locator('[data-chart-part="plot"]')
            .boundingBox();
        if (!box) throw new Error("no plot box");
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await expect(
            root.locator('aside[data-chart-part="tooltip"]'),
        ).toBeVisible();
        await expect(page.getByTestId("readout")).toContainText(
            /Measured|Forecast/,
        );

        await root.getByRole("button", { name: /Forecast/ }).click();
        await expect(forecast).toHaveCount(0);
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual(
            [],
        );
    });
});
