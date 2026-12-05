// Q5 in the built playground: the model API used as an app would, each scenario through `run`,
// `subscribe`, `dispatch` and middleware only. Synced charts, the URL, undo, tool calls, a
// cross-filter, and a live feed replacing the data under the hover, the selection and the focus.
import { expect, type Locator, type Page, test } from "@playwright/test";
import { PLAYGROUND } from "../ports.ts";

async function ready(chart: Locator) {
    await expect(
        chart.locator('[data-chart-part="line"]').first(),
    ).toHaveAttribute("d", /^M/);
    const plot = chart.locator('[data-chart-part="plot"]');
    const box = await plot.boundingBox();
    if (!box) throw new Error("no plot box");
    return { plot, x: box.x + box.width / 2, y: box.y + box.height / 2, box };
}

async function wheelZoom(page: Page, x: number, y: number) {
    await page.mouse.move(x, y);
    await page.mouse.wheel(0, -400);
}

async function brush(
    page: Page,
    box: { x: number; y: number; width: number; height: number },
    from: number,
    to: number,
) {
    const y = box.y + box.height / 2;
    await page.keyboard.down("Shift");
    await page.mouse.move(box.x + box.width * from, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * to, y, { steps: 6 });
    await page.mouse.up();
    await page.keyboard.up("Shift");
}

test.describe("synced-charts", () => {
    test("zooming one zooms the others, its steps transient on them too; the crosshair is shared", async ({
        page,
    }) => {
        await page.goto(`${PLAYGROUND}/synced-charts`);
        const charts = [0, 1, 2].map((index) =>
            page.getByTestId(`chart-${index}`),
        );
        const first = await ready(charts[0] as Locator);
        for (const chart of charts) await ready(chart);
        await wheelZoom(page, first.x, first.y);
        for (const chart of charts) {
            await expect(
                chart.locator('[data-chart-part="plot"]'),
            ).toHaveAttribute("data-zoomed", "");
        }
        const commits = page.getByTestId("commits-2");
        await expect
            .poll(async () => Number(await commits.getAttribute("data-final")))
            .toBeGreaterThanOrEqual(1);
        expect(
            Number(await commits.getAttribute("data-transient")),
        ).toBeGreaterThan(0);
        // the same time domain on all three
        const ticks = (chart: Locator) =>
            chart
                .locator('[data-axis-id="time"] [data-chart-part="axis-tick"]')
                .evaluateAll((nodes) =>
                    nodes.map((node) => node.getAttribute("data-value")).join(),
                );
        await expect
            .poll(() => ticks(charts[2] as Locator))
            .toBe(await ticks(charts[0] as Locator));

        await page.mouse.move(first.x + 40, first.y);
        await expect(
            (charts[1] as Locator).locator('[data-chart-part="crosshair"]'),
        ).toBeAttached();
        await expect(
            (charts[2] as Locator).locator('[data-chart-part="crosshair"]'),
        ).toBeAttached();
    });

    test("the shared controlled viewport works too", async ({ page }) => {
        await page.goto(`${PLAYGROUND}/synced-charts`);
        await page.getByTestId("sync-mode").selectOption("controlled");
        const charts = [0, 1, 2].map((index) =>
            page.getByTestId(`chart-${index}`),
        );
        const second = await ready(charts[1] as Locator);
        await wheelZoom(page, second.x, second.y);
        for (const chart of charts) {
            await expect(
                chart.locator('[data-chart-part="plot"]'),
            ).toHaveAttribute("data-zoomed", "");
        }
    });
});

test.describe("url-state", () => {
    test("the URL follows the chart, a reload restores it, back and forward work", async ({
        page,
    }) => {
        await page.goto(`${PLAYGROUND}/url-state`);
        const chart = page.getByTestId("chart");
        const { plot, x, y } = await ready(chart);
        await chart
            .locator('[data-chart-part="legend-item"][data-series-id="day-2"]')
            .click();
        await expect(page).toHaveURL(/hidden=day-2/);
        await wheelZoom(page, x, y);
        await expect(page).toHaveURL(/view=time%3A/);
        await plot.focus();
        await page.keyboard.press("ArrowRight");
        await page.keyboard.press("Enter");
        await expect(page).toHaveURL(/select=day-1\.\d+/);

        await page.reload();
        const again = await ready(page.getByTestId("chart"));
        await expect(again.plot).toHaveAttribute("data-zoomed", "");
        await expect(
            page
                .getByTestId("chart")
                .locator(
                    '[data-chart-part="legend-item"][data-series-id="day-2"]',
                ),
        ).toHaveAttribute("data-hidden", "");
        await expect(
            page
                .getByTestId("chart")
                .locator(
                    '[data-chart-part="selected-points"] [data-chart-part="point"]',
                ),
        ).toHaveCount(1);

        await page.goBack();
        await expect(page).not.toHaveURL(/select=/);
        await expect(
            page
                .getByTestId("chart")
                .locator(
                    '[data-chart-part="selected-points"] [data-chart-part="point"]',
                ),
        ).toHaveCount(0);
        await page.goForward();
        await expect(
            page
                .getByTestId("chart")
                .locator(
                    '[data-chart-part="selected-points"] [data-chart-part="point"]',
                ),
        ).toHaveCount(1);
    });

    test("an untrusted URL is refused with its code, never thrown", async ({
        page,
    }) => {
        await page.goto(`${PLAYGROUND}/url-state?select=day-1.-4`);
        await ready(page.getByTestId("chart"));
        await expect(page.getByTestId("url-refusal")).toHaveText(
            /invalid_payload|not_found|refused/,
        );
    });
});

test.describe("undo", () => {
    test("undo and redo restore the viewport, the brush and the selection; a gesture is one step", async ({
        page,
    }) => {
        await page.goto(`${PLAYGROUND}/undo`);
        const chart = page.getByTestId("chart");
        const { plot, x, y, box } = await ready(chart);
        const steps = page.getByTestId("steps");
        await wheelZoom(page, x, y);
        await expect(plot).toHaveAttribute("data-zoomed", "");
        await expect(steps).toHaveText("1 steps");
        await brush(page, box, 0.3, 0.5);
        await expect(chart.locator('[data-chart-part="brush"]')).toBeAttached();
        await expect(steps).toHaveText("2 steps");
        await plot.focus();
        await page.keyboard.press("ArrowRight");
        await page.keyboard.press("Enter");
        const selected = chart.locator(
            '[data-chart-part="selected-points"] [data-chart-part="point"]',
        );
        await expect(selected).toHaveCount(1);
        await expect(steps).toHaveText("3 steps");

        await page.getByTestId("undo").click();
        await expect(selected).toHaveCount(0);
        await page.keyboard.press("Control+z");
        await expect(chart.locator('[data-chart-part="brush"]')).toHaveCount(0);
        await page.getByTestId("undo").click();
        await expect(plot).not.toHaveAttribute("data-zoomed");
        await expect(page.getByTestId("undo")).toBeDisabled();

        await page.getByTestId("redo").click();
        await expect(plot).toHaveAttribute("data-zoomed", "");
        await page.keyboard.press("Control+Shift+z");
        await expect(chart.locator('[data-chart-part="brush"]')).toBeAttached();
    });
});

test.describe("ai-driven", () => {
    async function send(page: Page, text: string) {
        await page.getByTestId("envelope").fill(text);
        await page.getByTestId("send").click();
        return page.getByTestId("log").locator("li").first();
    }

    test("tool calls apply; malformed and refused ones come back with codes and paths", async ({
        page,
    }) => {
        await page.goto(`${PLAYGROUND}/ai-driven`);
        const chart = page.getByTestId("chart");
        const { plot } = await ready(chart);
        const q3 = JSON.stringify({
            command: "viewport.zoom",
            payload: {
                axisId: "time",
                domain: [Date.UTC(2025, 6, 1), Date.UTC(2025, 9, 1)],
            },
        });
        await expect(await send(page, q3)).toHaveText(/applied/);
        await expect(plot).toHaveAttribute("data-zoomed", "");
        const hide = (seriesId: string) =>
            JSON.stringify({ command: "series.hide", payload: { seriesId } });
        await expect(await send(page, hide("day-2"))).toHaveText(/applied/);
        await expect(await send(page, hide("day-1"))).toHaveText(
            /vetoed at \/seriesId/,
        );
        await expect(chart.locator('[data-chart-part="line"]')).toHaveCount(1);
        await expect(
            await send(
                page,
                JSON.stringify({
                    command: "viewport.zoom",
                    payload: { axisId: "time", domain: "Q3" },
                }),
            ),
        ).toHaveText(/invalid_payload at \/(payload\/)?domain/);
        await expect(
            await send(
                page,
                JSON.stringify({ command: "chart.delete", payload: {} }),
            ),
        ).toHaveText(/unknown_command/);
        await expect(await send(page, "zoom to Q3 please")).toHaveText(
            /invalid_json/,
        );
        await expect(
            await send(page, JSON.stringify({ command: "series.hide" })),
        ).toHaveText(/invalid_payload/);
    });
});

test.describe("cross-filter", () => {
    test("a brush filters the plain table and the bar chart", async ({
        page,
    }) => {
        await page.goto(`${PLAYGROUND}/cross-filter`);
        const chart = page.getByTestId("chart");
        const { box } = await ready(chart);
        const rows = page.getByTestId("month-table").locator("tbody tr");
        await expect(rows).toHaveCount(12);
        const bars = page
            .getByTestId("bar-chart")
            .locator('[data-chart-part="bar"]');
        const heights = () =>
            bars.evaluateAll((nodes) =>
                nodes.map((node) => Number(node.getAttribute("height"))),
            );
        await expect
            .poll(async () => (await heights()).filter((h) => h > 0).length)
            .toBe(12);
        await brush(page, box, 0.4, 0.6);
        await expect.poll(() => rows.count()).toBeLessThan(6);
        await expect
            .poll(async () => (await heights()).filter((h) => h > 0).length)
            .toBeLessThan(6);
        await expect
            .poll(() => rows.count())
            .toBe((await heights()).filter((h) => h > 0).length);
    });
});

test.describe("live-feed", () => {
    test("the hover, the selection and the focus stay on their points while the data moves", async ({
        page,
    }) => {
        await page.goto(`${PLAYGROUND}/live-feed`);
        const chart = page.getByTestId("chart");
        const { plot, x, y } = await ready(chart);
        const status = page.getByTestId("feed-status");
        await expect
            .poll(async () => Number(await status.getAttribute("data-ticks")))
            .toBeGreaterThan(3);

        await page.mouse.move(x, y);
        await expect(page.getByTestId("tooltip")).toBeVisible();
        await page.mouse.move(x + 5, y);
        await expect(page.getByTestId("tooltip")).toBeVisible();

        await plot.focus();
        await page.keyboard.press("End");
        await page.keyboard.press("ArrowLeft");
        await page.keyboard.press("Enter");
        const selected = chart.locator(
            '[data-chart-part="selected-points"] [data-chart-part="point"]',
        );
        await expect(selected).toHaveCount(1);
        const indicator = page.getByTestId("focus-indicator");
        const before = {
            selected: Number(await selected.getAttribute("data-index")),
            focused: Number(await indicator.getAttribute("data-index")),
            drops: Number(await status.getAttribute("data-drops")),
        };
        // wait for a drop of the oldest points: every index shifts
        await expect
            .poll(async () => Number(await status.getAttribute("data-drops")), {
                timeout: 10_000,
            })
            .toBeGreaterThan(before.drops);
        const after = {
            selected: Number(await selected.getAttribute("data-index")),
            focused: Number(await indicator.getAttribute("data-index")),
        };
        expect(after.selected).toBeLessThan(before.selected);
        expect(before.selected - after.selected).toBe(
            before.focused - after.focused,
        );
        // the remap is the app's own commit: its formatter stays quiet for it
        await expect(page.getByTestId("live-region")).toHaveText(/selected\.$/);
    });
});
