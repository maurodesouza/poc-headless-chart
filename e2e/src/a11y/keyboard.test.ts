// Q4 in the built playground: the chart is one tab stop reached by keyboard, the arrows walk the
// points (SVG and canvas alike), every announcement is the app's sentence in a polite live
// region, bursts are throttled, the data table renders only the rows in view, and axe finds no
// violation with everything open.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { PLAYGROUND } from "../ports.ts";

async function open(page: Page, scenario: string) {
    await page.goto(`${PLAYGROUND}/${scenario}`);
    const chart = page.getByTestId("chart");
    const plot = chart.locator('[data-chart-part="plot"]');
    await expect(plot).toBeAttached();
    const region = page.getByTestId("live-region");
    return { chart, plot, region };
}

test.describe("a11y-line: the keyboard on SVG", () => {
    test("Tab reaches the plot, a named group; the arrows walk points and series", async ({
        page,
    }) => {
        const { plot, region } = await open(page, "a11y-line");
        await expect(plot).toHaveAttribute("tabindex", "0");
        // Tab from the summary paragraph lands on the plot: it is the chart's first tab stop
        await page.locator("main p").first().click();
        await page.keyboard.press("Tab");
        await expect(plot).toBeFocused();
        await expect(plot).toHaveAttribute("data-focus-visible", "");

        await page.keyboard.press("ArrowRight");
        await expect(region).toHaveText(
            /^Lisbon, Jan 1, 2025: [-\d.,]+\. Point 1 of 365\.$/,
        );
        const indicator = page.getByTestId("focus-indicator");
        await expect(indicator).toHaveAttribute("data-index", "0");
        await page.keyboard.press("ArrowRight");
        await expect(indicator).toHaveAttribute("data-index", "1");
        await page.keyboard.press("ArrowDown");
        await expect(indicator).toHaveAttribute("data-series-id", "day-2");
        await expect(region).toHaveText(
            /^Porto, Jan 2, 2025: .* Point 2 of 365\.$/,
        );
        await page.keyboard.press("End");
        await expect(region).toHaveText(/Point 365 of 365\.$/);
        await page.keyboard.press("Home");
        await expect(region).toHaveText(/Point 1 of 365\.$/);
    });

    test("Enter selects, + zooms around the focus, Escape clears; all announced in the app's words", async ({
        page,
    }) => {
        const { chart, plot, region } = await open(page, "a11y-line");
        await plot.focus();
        await page.keyboard.press("PageDown");
        await page.keyboard.press("Enter");
        await expect(region).toHaveText(/^Selected Lisbon, .*\. 1 selected\.$/);
        await expect(
            chart.locator(
                '[data-chart-part="selected-points"] [data-chart-part="point"]',
            ),
        ).toHaveCount(1);
        await page.keyboard.press("Shift+Enter");
        await page.keyboard.press("ArrowRight");
        await page.keyboard.press("Shift+Enter");
        await expect(region).toHaveText(/2 selected\.$/);

        await page.keyboard.press("+");
        await expect(region).toHaveText(/^Showing .* to .*\.$/);
        await expect(plot).toHaveAttribute("data-zoomed", "");
        await page.keyboard.press("-");
        await page.keyboard.press("-");
        await page.keyboard.press("-");
        await page.keyboard.press("-");
        await expect(region).toHaveText("Showing everything.");
        await expect(plot).not.toHaveAttribute("data-zoomed", "");

        await page.keyboard.press("Escape");
        await expect(region).toHaveText("Left the points.");
        await expect(page.getByTestId("focus-indicator")).toHaveCount(0);
    });

    test("a held key is throttled: the first and the last are said, not every step", async ({
        page,
    }) => {
        const { plot, region } = await open(page, "a11y-line");
        await plot.focus();
        await region.evaluate((element) => {
            const texts: string[] = [];
            (window as unknown as { __texts: string[] }).__texts = texts;
            new MutationObserver(() =>
                texts.push(element.textContent ?? ""),
            ).observe(element, {
                childList: true,
                characterData: true,
                subtree: true,
            });
        });
        for (let i = 0; i < 20; i++) {
            await page.keyboard.press("ArrowRight", { delay: 0 });
        }
        await expect(region).toHaveText(/Point 20 of 365\.$/);
        const texts = await page.evaluate(
            () => (window as unknown as { __texts: string[] }).__texts,
        );
        expect(texts[0]).toMatch(/Point 1 of 365\.$/);
        expect(texts.at(-1)).toMatch(/Point 20 of 365\.$/);
        expect(texts.length).toBeLessThan(20);
    });

    test("the data table: the app's columns, the rows in view only, the real row count", async ({
        page,
    }) => {
        await open(page, "a11y-line");
        await page.getByTestId("toggle-table").click();
        const table = page.getByTestId("data-table");
        await expect(table.locator("table")).toHaveAttribute(
            "aria-rowcount",
            "366",
        );
        await expect(
            table.getByRole("columnheader", { name: "Day" }),
        ).toBeVisible();
        const rows = table.locator('[data-chart-part="data-table-row"]');
        expect(await rows.count()).toBeLessThan(40);
        await expect(rows.first()).toHaveAttribute("aria-rowindex", "2");
        await table.evaluate((element) => {
            element.scrollTop = 200 * 24;
        });
        await expect(rows.first()).toHaveAttribute(
            "data-index",
            String(200 - 8),
        );
        await expect(rows.first().locator("td").first()).toHaveText(/2025$/);
    });

    test("no axe violation with the focus, the keymap help and the table open", async ({
        page,
    }) => {
        const { plot } = await open(page, "a11y-line");
        await plot.focus();
        await page.keyboard.press("ArrowRight");
        await page.getByTestId("keymap-help").locator("summary").click();
        await page.getByTestId("toggle-table").click();
        const results = await new AxeBuilder({ page }).analyze();
        expect(results.violations).toEqual([]);
    });

    test("the accessibility tree: a named group, a status, the table", async ({
        page,
    }) => {
        const { chart, plot } = await open(page, "a11y-line");
        await plot.focus();
        await page.keyboard.press("ArrowRight");
        await expect(chart).toMatchAriaSnapshot(`
            - group "Daily values, Lisbon and Porto, 2025"
            - status: /^Lisbon, Jan 1, 2025/
        `);
    });
});

test.describe("a11y-scatter: the keyboard on canvas", () => {
    test("the arrows walk an unsorted cluster in x order, over the canvas", async ({
        page,
    }) => {
        const { chart, plot, region } = await open(page, "a11y-scatter");
        await expect(
            chart.locator('[data-chart-part="canvas"]'),
        ).toBeAttached();
        await plot.focus();
        const xs: number[] = [];
        for (let i = 0; i < 4; i++) {
            await page.keyboard.press("ArrowRight");
            await expect(region).toHaveText(
                new RegExp(`Point ${i + 1} of [\\d,]+\\.$`),
            );
            const text = (await region.textContent()) ?? "";
            const x = /, ([-\d.,]+): /.exec(text)?.[1] ?? "";
            xs.push(Number(x.replaceAll(",", "")));
        }
        expect(xs).toEqual([...xs].sort((a, b) => a - b));
        await expect(region).toHaveText(/^North cluster, /);
        await expect(page.getByTestId("focus-indicator")).toBeAttached();
        await page.keyboard.press("ArrowDown");
        await expect(region).toHaveText(/^East cluster, /);
        await page.keyboard.press("Enter");
        await expect(
            chart.locator(
                '[data-chart-part="selected-points"] [data-chart-part="point"]',
            ),
        ).toHaveCount(1);
    });

    test("the accessibility tree: the canvas is hidden, the named group and the status remain", async ({
        page,
    }) => {
        const { chart, plot } = await open(page, "a11y-scatter");
        await plot.focus();
        await page.keyboard.press("ArrowRight");
        await expect(chart).toMatchAriaSnapshot(`
            - group "Six clusters of points"
            - status: /^North cluster, /
        `);
    });

    test("a 50 k-row data table renders a few dozen rows; no axe violation", async ({
        page,
    }) => {
        await open(page, "a11y-scatter");
        await page.getByTestId("toggle-table").click();
        const table = page.getByTestId("data-table");
        const count = Number(
            await table.locator("table").getAttribute("aria-rowcount"),
        );
        expect(count).toBeGreaterThan(10_000);
        expect(
            await table.locator('[data-chart-part="data-table-row"]').count(),
        ).toBeLessThan(40);
        const results = await new AxeBuilder({ page }).analyze();
        expect(results.violations).toEqual([]);
    });
});

test("line-1m: the keyboard on 3 × 1 M points, and a million-row table", async ({
    page,
}) => {
    await page.goto(`${PLAYGROUND}/line-1m`);
    const chart = page.getByTestId("chart");
    const plot = chart.locator('[data-chart-part="plot"]');
    await expect(
        chart.locator('[data-chart-part="line"]').first(),
    ).toHaveAttribute("d", /^M/);
    await plot.focus();
    await page.keyboard.press("ArrowRight");
    await expect(chart.locator('[data-chart-part="live-region"]')).toHaveText(
        /^Alpha, .*Point 1 of 1,000,000\.$/,
    );
    await page.keyboard.press("End");
    await expect(chart.locator('[data-chart-part="live-region"]')).toHaveText(
        /Point 1,000,000 of 1,000,000\.$/,
    );
    await page.getByTestId("toggle-table").click();
    const table = page.getByTestId("data-table");
    await expect(table.locator("table")).toHaveAttribute(
        "aria-rowcount",
        "1000001",
    );
    expect(
        await table.locator('[data-chart-part="data-table-row"]').count(),
    ).toBeLessThan(40);
    await table.evaluate((element) => {
        element.scrollTop = element.scrollHeight;
    });
    await expect(
        table.locator('[data-chart-part="data-table-row"]').last(),
    ).toHaveAttribute("aria-rowindex", "1000001");
});
