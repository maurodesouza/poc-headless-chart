import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { PLAYGROUND } from "../ports.ts";

async function open(page: Page, scenario: string) {
    await page.goto(`${PLAYGROUND}/${scenario}`);
    const root = page.getByTestId("chart");
    await expect(
        root.locator('[data-chart-part="line"]').first(),
    ).toHaveAttribute("d", /^M/);
    return { root, plot: root.locator('[data-chart-part="plot"]') };
}

async function centre(page: Page, scenario: string) {
    const chart = await open(page, scenario);
    const box = await chart.plot.boundingBox();
    if (!box) throw new Error("no plot box");
    return { ...chart, x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test.describe("line-1m: 3 × 1 M points in SVG", () => {
    test("draws three downsampled lines and the axes, with no axe violation", async ({
        page,
    }) => {
        const { root } = await open(page, "line-1m");
        await expect(root.locator('[data-chart-part="line"]')).toHaveCount(3);
        // min-max keeps at most 4 points per pixel column: a few thousand vertices, not a million
        const vertices = await root
            .locator('[data-chart-part="line"]')
            .first()
            .evaluate(
                (path) => (path.getAttribute("d")?.match(/L/g) ?? []).length,
            );
        expect(vertices).toBeGreaterThan(500);
        expect(vertices).toBeLessThan(5000);
        await expect(
            root.locator('[data-chart-part="axis-tick"]').first(),
        ).toBeAttached();
        const results = await new AxeBuilder({ page }).analyze();
        expect(results.violations).toEqual([]);
    });

    test("zooms on the wheel, pans on a drag, and resets on a double click", async ({
        page,
    }) => {
        const { root, plot, x, y } = await centre(page, "line-1m");
        const line = root.locator('[data-chart-part="line"]').first();
        const full = await line.getAttribute("d");
        const ticks = () =>
            root
                .locator('[data-axis-id="time"] [data-chart-part="axis-tick"]')
                .evaluateAll((nodes) =>
                    nodes.map((node) => node.getAttribute("data-value")).join(),
                );
        const fullTicks = await ticks();

        await page.mouse.move(x, y);
        await page.mouse.wheel(0, -400);
        await expect(root).toHaveAttribute("data-zoomed", "");
        await expect(plot).toHaveAttribute("data-zoomed", "");
        const zoomed = await line.getAttribute("d");
        expect(zoomed).not.toBe(full);
        await expect.poll(ticks).not.toBe(fullTicks);
        const zoomedTicks = await ticks();

        await page.mouse.down();
        await page.mouse.move(x - 200, y, { steps: 8 });
        await page.mouse.up();
        await expect(line).not.toHaveAttribute("d", zoomed ?? "");
        await expect.poll(ticks).not.toBe(zoomedTicks);

        await page.mouse.dblclick(x, y);
        await expect(root).not.toHaveAttribute("data-zoomed");
        await expect(line).toHaveAttribute("d", full ?? "");
    });

    test("shows the crosshair and the tooltip on hover, and hides them on leave", async ({
        page,
    }) => {
        const { root, x, y } = await centre(page, "line-1m");
        await page.mouse.move(x, y);
        const crosshair = root.locator('[data-chart-part="crosshair-line"]');
        await expect(crosshair).toBeAttached();
        // the crosshair follows the pointer (to the point under it)
        const at = Number(await crosshair.getAttribute("x1"));
        await page.mouse.move(x + 150, y);
        await expect
            .poll(async () => Number(await crosshair.getAttribute("x1")))
            .toBeGreaterThan(at + 120);
        const tooltip = page.getByTestId("tooltip");
        await expect(tooltip).toBeVisible();
        await expect(tooltip).toContainText(/Alpha|Beta|Gamma/);
        await page.mouse.move(5, 5);
        await expect(root.locator('[data-chart-part="crosshair"]')).toHaveCount(
            0,
        );
        await expect(tooltip).toHaveCount(0);
    });

    test("hides a series from its legend toggle", async ({ page }) => {
        const { root } = await open(page, "line-1m");
        const beta = root.getByRole("button", { name: "Beta" });
        await expect(beta).toHaveAttribute("aria-pressed", "true");
        await beta.click();
        await expect(beta).toHaveAttribute("aria-pressed", "false");
        await expect(beta).toHaveAttribute("data-hidden", "");
        await expect(root.locator('[data-chart-part="series"]')).toHaveCount(2);
        await expect(
            root.locator('[data-series-id="walk-2"][data-chart-part="series"]'),
        ).toHaveCount(0);
    });

    test("follows the dark theme through the palette roles", async ({
        page,
    }) => {
        await page.emulateMedia({ colorScheme: "light" });
        const { root } = await open(page, "line-1m");
        const stroke = () =>
            root
                .locator('[data-chart-part="line"]')
                .first()
                .evaluate((path) => getComputedStyle(path).stroke);
        const light = await stroke();
        await page.emulateMedia({ colorScheme: "dark" });
        await expect.poll(stroke).not.toBe(light);
    });
});

test.describe("line-1m-area", () => {
    test("draws each area with its line on top", async ({ page }) => {
        await page.goto(`${PLAYGROUND}/line-1m-area`);
        const root = page.getByTestId("chart");
        await expect(root.locator('[data-chart-part="area"]')).toHaveCount(3);
        await expect(root.locator('[data-chart-part="line"]')).toHaveCount(3);
        await expect(
            root.locator('[data-chart-part="area"]').first(),
        ).toHaveAttribute("d", /Z$/);
    });
});
