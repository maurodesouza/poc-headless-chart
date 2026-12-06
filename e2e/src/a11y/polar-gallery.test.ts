// Q8, the polar family in the built playground: each chart is one tab stop, the arrows walk the
// slices, bars and vertices (Down/Up: the next series), every announcement is the app's
// sentence, hover and click go through the sector hit test, a slice explodes through a command,
// and axe finds no violation.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { PLAYGROUND } from "../ports.ts";

async function card(page: Page, id: string) {
    const section = page.getByTestId(`chart-${id}`);
    const plot = section.locator('[data-chart-part="plot"]');
    await expect(
        section.locator('[data-chart-part="mark"]').first(),
    ).toBeAttached();
    return {
        section,
        plot,
        region: section.getByTestId("live-region"),
        mark: (index: number, seriesId?: string) =>
            section.locator(
                `[data-chart-part="mark"][data-index="${index}"]${seriesId ? `[data-series-id="${seriesId}"]` : ""}`,
            ),
    };
}

test.describe("polar-gallery", () => {
    test.beforeEach(async ({ page }) => {
        await page.goto(`${PLAYGROUND}/polar-gallery`);
    });

    test("pie: the arrows walk the slices with their share; Enter selects; explode moves a slice", async ({
        page,
    }) => {
        const pie = await card(page, "pie");
        await pie.plot.focus();
        await page.keyboard.press("ArrowRight");
        await expect(pie.region).toHaveText(
            "Browser share, Chromium: 64.2%, 64.2%. 1 of 5.",
        );
        await page.keyboard.press("ArrowRight");
        await expect(pie.region).toHaveText(/^Browser share, Safari: 18.6%/);
        await expect(pie.mark(1)).toHaveAttribute("data-focused", "");
        await expect(
            pie.section.getByTestId("focus-indicator"),
        ).toHaveAttribute("data-index", "1");
        await page.keyboard.press("End");
        await expect(pie.region).toHaveText(/5 of 5\.$/);
        await page.keyboard.press("Enter");
        await expect(pie.mark(4)).toHaveAttribute("data-selected", "");
        await expect(pie.region).toHaveText("1 selected.");
        const before = await pie.mark(4).getAttribute("d");
        await pie.section.getByTestId("explode").click();
        await expect(pie.mark(4)).toHaveAttribute("data-exploded", "");
        expect(await pie.mark(4).getAttribute("d")).not.toBe(before);
    });

    test("pie: hover and click go through the sector hit test", async ({
        page,
    }) => {
        const pie = await card(page, "pie");
        const box = await pie.mark(1).boundingBox();
        if (!box) throw new Error("no slice box");
        // Safari's slice is at the lower left: its bounding box' centre is inside it
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await expect(pie.mark(1)).toHaveAttribute("data-hovered", "");
        await expect(
            pie.section.locator('[data-chart-part="tooltip"]'),
        ).toHaveText(/Safari/);
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        await expect(pie.mark(1)).toHaveAttribute("data-selected", "");
    });

    test("donut: the centre slot follows the focus", async ({ page }) => {
        const donut = await card(page, "donut");
        await expect(donut.section).toContainText("All browsers");
        await donut.plot.focus();
        await page.keyboard.press("ArrowRight");
        await page.keyboard.press("ArrowRight");
        await expect(donut.section).toContainText("Safari");
    });

    test("radar: Down moves to the other team on the same skill", async ({
        page,
    }) => {
        const radar = await card(page, "radar");
        await radar.plot.focus();
        await page.keyboard.press("ArrowRight");
        await page.keyboard.press("ArrowRight");
        await expect(radar.region).toHaveText(/^Team A, Power: 62\./);
        await page.keyboard.press("ArrowDown");
        await expect(radar.region).toHaveText(/^Team B, Power: 88\./);
        await expect(radar.mark(1, "rival")).toHaveAttribute(
            "data-focused",
            "",
        );
        await expect(
            radar.section.locator(
                '[data-chart-part="guide"][data-kind="spoke"]',
            ),
        ).toHaveCount(6);
    });

    test("gauge, polar bars and rose: one value, stacked bars, petals by month", async ({
        page,
    }) => {
        const gauge = await card(page, "gauge");
        await gauge.plot.focus();
        await page.keyboard.press("ArrowRight");
        await expect(gauge.region).toHaveText(/^Server load, now: 72%, 72%\./);
        const bars = await card(page, "polar-bars");
        await bars.plot.focus();
        await page.keyboard.press("End");
        await expect(bars.region).toHaveText(
            /^North wind, Dec: 15 kn\. 12 of 12\./,
        );
        await page.keyboard.press("ArrowDown");
        await expect(bars.region).toHaveText(/^South wind, Dec: 5 kn\./);
        const rose = await card(page, "rose");
        await expect(
            rose.section.locator('[data-chart-part="mark"]'),
        ).toHaveCount(12);
    });

    test("the accessibility tree: named groups, statuses, the cards' headings", async ({
        page,
    }) => {
        const pie = await card(page, "pie");
        await pie.plot.focus();
        await page.keyboard.press("ArrowRight");
        await expect(pie.section).toMatchAriaSnapshot(`
            - heading "Pie" [level=2]
            - paragraph: Browser share, five slices.
            - group "Browser share"
            - status: /^Browser share, Chromium/
            - button "Pull the focused slice out"
        `);
    });

    test("no axe violation, with a focus, the keymap help and a table open", async ({
        page,
    }) => {
        const pie = await card(page, "pie");
        await pie.plot.focus();
        await page.keyboard.press("ArrowRight");
        await pie.section.getByTestId("keymap-help").locator("summary").click();
        await pie.section.getByTestId("data-table").locator("summary").click();
        const results = await new AxeBuilder({ page }).analyze();
        expect(results.violations).toEqual([]);
    });
});
