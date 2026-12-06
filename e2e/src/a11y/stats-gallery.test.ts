// Q8, the statistical, financial and matrix families in the built playground: the histogram's
// bars, the boxes and their outliers, the violins, the candles (1 M bars: zoom, pan, multi-value
// sentences), the heatmap's grid and the calendar's weeks, each by keyboard with the app's
// sentences; hover and selection; axe finds nothing.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { PLAYGROUND } from "../ports.ts";

async function card(page: Page, id: string) {
    const section = page.getByTestId(`chart-${id}`);
    return {
        section,
        plot: section.locator('[data-chart-part="plot"]'),
        region: section.getByTestId("live-region"),
    };
}

test.describe("stats-gallery", () => {
    test.beforeEach(async ({ page }) => {
        await page.goto(`${PLAYGROUND}/stats-gallery`);
        await expect(
            page.locator('[data-chart-part="mark"][data-shape="box"]'),
        ).toHaveCount(5);
    });

    test("histogram: the bars by keyboard, a range and a count each; hover and select", async ({
        page,
    }) => {
        const histogram = await card(page, "histogram");
        await histogram.plot.focus();
        await page.keyboard.press("ArrowRight");
        await expect(histogram.region).toHaveText(
            /^[\d.,]+ ms to [\d.,]+ ms: \d+ requests\. 1 of \d+\.$/,
        );
        await page.keyboard.press("End");
        await page.keyboard.press("Enter");
        await expect(histogram.region).toHaveText("1 selected.");
        const bar = histogram.section
            .locator('[data-chart-part="mark"]')
            .nth(5);
        const box = await bar.boundingBox();
        if (!box) throw new Error("no bar");
        await page.mouse.move(box.x + box.width / 2, box.y + box.height - 2);
        await expect(bar).toHaveAttribute("data-hovered", "");
        await expect(
            histogram.section.locator('[data-chart-part="tooltip"]'),
        ).toHaveText(/requests/);
    });

    test("box plot: the groups with their quartiles; Down into the outliers, Up back", async ({
        page,
    }) => {
        const boxes = await card(page, "box");
        await boxes.plot.focus();
        await page.keyboard.press("ArrowRight");
        await expect(boxes.region).toHaveText(
            /^North: median [\d.]+ ms, quartiles [\d.]+ ms to [\d.]+ ms, whiskers [\d.]+ ms to [\d.]+ ms, \d+ outliers\. 1 of 5\.$/,
        );
        await page.keyboard.press("ArrowDown");
        await expect(boxes.region).toHaveText(/^North outlier: [\d.]+ ms\.$/);
        await page.keyboard.press("ArrowUp");
        await page.keyboard.press("ArrowRight");
        await expect(boxes.region).toHaveText(/^East: median/);
    });

    test("violin: mirrored density shapes, the same keyboard", async ({
        page,
    }) => {
        const violins = await card(page, "violin");
        await expect(
            violins.section.locator(
                '[data-chart-part="mark"][data-part="violin"]',
            ),
        ).toHaveCount(5);
        await violins.plot.focus();
        await page.keyboard.press("End");
        await expect(violins.region).toHaveText(
            /^Central: median .* 5 of 5\.$/,
        );
    });

    test("no axe violation, with a focus and a table open", async ({
        page,
    }) => {
        const boxes = await card(page, "box");
        await boxes.plot.focus();
        await page.keyboard.press("ArrowRight");
        await boxes.section
            .getByTestId("data-table")
            .locator("summary")
            .click();
        const results = await new AxeBuilder({ page }).analyze();
        expect(results.violations).toEqual([]);
    });
});

test.describe("candles-1m", () => {
    test("a million bars: zoom to single bars, pan, and the bar's prices by keyboard", async ({
        page,
    }) => {
        await page.goto(`${PLAYGROUND}/candles-1m`);
        await page.waitForFunction(
            () =>
                (window.__pocChart?.painter?.get("paint-stats").marks ?? 0) > 0,
        );
        const candles = await card(page, "candles");
        const marks = async () =>
            page.evaluate(
                () => window.__pocChart?.painter?.get("paint-stats").marks ?? 0,
            );
        // aggregated: one candle and one volume bar per 3 px column at most
        expect(await marks()).toBeLessThanOrEqual(700);
        await candles.plot.focus();
        await page.keyboard.press("ArrowRight");
        await expect(candles.region).toHaveText(
            /^Jan 2, \d\d:\d\d [AP]M: open [\d.]+, high [\d.]+, low [\d.]+, close [\d.]+, volume [\d.K]+\. 1 of 1,?000,?000\.$/,
        );
        for (let i = 0; i < 24; i++) await page.keyboard.press("+");
        await expect
            .poll(async () =>
                page.evaluate(
                    () =>
                        window.__pocChart?.model?.get("viewport").bar?.[1] ??
                        1e9,
                ),
            )
            .toBeLessThan(10_000);
        const box = await candles.plot.boundingBox();
        if (!box) throw new Error("no plot");
        const before = await page.evaluate(
            () => window.__pocChart?.model?.get("viewport").bar?.[0] ?? 0,
        );
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(
            box.x + box.width / 2 - 200,
            box.y + box.height / 2,
            { steps: 5 },
        );
        await page.mouse.up();
        const after = await page.evaluate(
            () => window.__pocChart?.model?.get("viewport").bar?.[0] ?? 0,
        );
        expect(after).toBeGreaterThan(before);
        // zoomed in: still painting, single bars and their volume
        expect(await marks()).toBeGreaterThan(0);
        // the canvas family passes axe like the SVG ones, with a bar focused
        const results = await new AxeBuilder({ page }).analyze();
        expect(results.violations).toEqual([]);
    });
});

test.describe("heatmap-gallery", () => {
    test("heatmap: the grid by keyboard (days across, hours up); calendar: weeks across, days down", async ({
        page,
    }) => {
        await page.goto(`${PLAYGROUND}/heatmap-gallery`);
        const heatmap = await card(page, "heatmap");
        await heatmap.plot.focus();
        await page.keyboard.press("ArrowRight");
        await expect(heatmap.region).toHaveText(
            /^Thu, Jan 1, 0:00: [\d,]+ visits\.$/,
        );
        await page.keyboard.press("ArrowUp");
        await expect(heatmap.region).toHaveText(/^Thu, Jan 1, 1:00: /);
        await page.keyboard.press("ArrowRight");
        await expect(heatmap.region).toHaveText(/^Fri, Jan 2, 1:00: /);
        const calendar = await card(page, "calendar");
        await expect(
            calendar.section.locator('[data-chart-part="mark"]'),
        ).toHaveCount(365);
        await calendar.plot.focus();
        await page.keyboard.press("ArrowRight");
        await expect(calendar.region).toHaveText(
            /^Thu, Jan 1: [\d,]+ visits\.$/,
        );
        await page.keyboard.press("ArrowRight");
        await expect(calendar.region).toHaveText(/^Thu, Jan 8: /);
        await page.keyboard.press("ArrowDown");
        await expect(calendar.region).toHaveText(/^Fri, Jan 9: /);
        await page.keyboard.press("Enter");
        await expect(
            calendar.section.locator('[data-chart-part="mark"][data-selected]'),
        ).toHaveCount(1);
    });

    test("no axe violation, with a focus and a table open", async ({
        page,
    }) => {
        await page.goto(`${PLAYGROUND}/heatmap-gallery`);
        const calendar = await card(page, "calendar");
        await calendar.plot.focus();
        await page.keyboard.press("ArrowRight");
        await calendar.section
            .getByTestId("data-table")
            .locator("summary")
            .click();
        const results = await new AxeBuilder({ page }).analyze();
        expect(results.violations).toEqual([]);
    });
});
