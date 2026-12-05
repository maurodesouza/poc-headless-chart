import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { PLAYGROUND } from "../ports.ts";

test.describe("the playground shell", () => {
    test("lists the scenarios and has no axe violation", async ({ page }) => {
        await page.goto(PLAYGROUND);
        await expect(page.getByTestId("scenario-list")).toBeAttached();
        await expect(page.getByText("Pick a scenario.")).toBeVisible();
        const results = await new AxeBuilder({ page }).analyze();
        expect(results.violations).toEqual([]);
    });

    test("switches between the system, light and dark themes", async ({
        page,
    }) => {
        await page.emulateMedia({ colorScheme: "light" });
        await page.goto(PLAYGROUND);
        const html = page.locator("html");
        const background = () =>
            page.evaluate(
                () => getComputedStyle(document.body).backgroundColor,
            );
        await expect(html).not.toHaveAttribute("data-theme");
        expect(await background()).toBe("rgb(255, 255, 255)");

        await page.getByTestId("theme-switch").click();
        await expect(html).toHaveAttribute("data-theme", "light");
        await page.getByTestId("theme-switch").click();
        await expect(html).toHaveAttribute("data-theme", "dark");
        expect(await background()).not.toBe("rgb(255, 255, 255)");

        // the choice survives a reload
        await page.reload();
        await expect(html).toHaveAttribute("data-theme", "dark");

        // "system" follows the media query
        await page.getByTestId("theme-switch").click();
        await expect(html).not.toHaveAttribute("data-theme");
        await page.emulateMedia({ colorScheme: "dark" });
        expect(await background()).not.toBe("rgb(255, 255, 255)");
    });

    test("serves a scenario at its route", async ({ page }) => {
        await page.goto(`${PLAYGROUND}/perf-placeholder`);
        await expect(page.getByTestId("perf-target")).toBeVisible();
    });
});
