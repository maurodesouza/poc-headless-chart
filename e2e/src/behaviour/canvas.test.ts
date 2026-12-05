// The canvas renderer in the built playground (Q2): scatter-300k draws on a canvas with the core's
// hit-testing driving the SVG overlay (crosshair, tooltip, selected points), the theme switch
// repaints the canvas from the new tokens without a reload, and line-1m-canvas shows both token
// and paint function modes.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import "../perf/page-globals.ts";
import { PLAYGROUND } from "../ports.ts";

async function open(page: Page, scenario: string) {
    await page.goto(`${PLAYGROUND}/${scenario}`);
    await page.waitForFunction(() => window.__pocFirstRender !== undefined);
    const root = page.getByTestId("chart");
    const plot = root.locator('[data-chart-part="plot"]');
    const box = await plot.boundingBox();
    if (!box) throw new Error("no plot box");
    return { root, plot, box };
}

/** A data point of a series, in the page's coordinates (from the engine's view). */
async function pointOf(page: Page, seriesIndex: number, index: number) {
    return page.evaluate(
        ([s, i]) => {
            const series = window.__pocChart?.engine.get("view").series[s];
            if (!series) throw new Error("no series");
            return {
                seriesId: series.seriesId,
                px: series.points[i * 2] as number,
                py: series.points[i * 2 + 1] as number,
            };
        },
        [seriesIndex, index] as const,
    );
}

/** The canvas pixel (RGB) under a CSS position of the plot. */
async function canvasPixel(page: Page, x: number, y: number) {
    return page.evaluate(
        ([cx, cy]) => {
            const canvas = document.querySelector(
                '[data-chart-part="canvas"]',
            ) as HTMLCanvasElement;
            const scale = canvas.width / canvas.getBoundingClientRect().width;
            const context = canvas.getContext("2d") as CanvasRenderingContext2D;
            const [r, g, b] = context.getImageData(
                Math.floor(cx * scale),
                Math.floor(cy * scale),
                1,
                1,
            ).data;
            return `rgb(${r}, ${g}, ${b})`;
        },
        [x, y] as const,
    );
}

test.describe("scatter-300k: a headless canvas", () => {
    test("draws 300 k points on the canvas, with no axe violation", async ({
        page,
    }) => {
        const { root } = await open(page, "scatter-300k");
        const canvas = root.locator('[data-chart-part="canvas"]');
        await expect(canvas).toHaveAttribute("data-mode", "tokens");
        const stats = await page.evaluate(() =>
            window.__pocChart?.painter?.get("paint-stats"),
        );
        expect(stats?.rasterPoints).toBe(300_000);
        // the canvas is under the plot, which takes the pointer
        expect(
            await canvas.evaluate(
                (element) => getComputedStyle(element).pointerEvents,
            ),
        ).toBe("none");
        const results = await new AxeBuilder({ page }).analyze();
        expect(results.violations).toEqual([]);
    });

    test("hover, click and shift-click hit the same points as the core, shown in the SVG layer", async ({
        page,
    }) => {
        const { root, box } = await open(page, "scatter-300k");
        const first = await pointOf(page, 0, 10);
        await page.mouse.move(box.x + first.px, box.y + first.py);
        const marker = root.locator('[data-chart-part="crosshair-marker"]');
        await expect(marker).toHaveAttribute("data-series-id", first.seriesId);
        await expect(page.getByTestId("tooltip")).toBeVisible();
        await page.mouse.click(box.x + first.px, box.y + first.py);
        const selected = root.locator(
            '[data-chart-part="selected-points"] [data-chart-part="point"]',
        );
        await expect(selected).toHaveCount(1);
        await expect(selected).toHaveAttribute("data-selected", "");
        await expect(selected).toHaveAttribute(
            "data-series-id",
            first.seriesId,
        );
        // the selected mark sits on the hovered point
        expect(Number(await selected.getAttribute("cx"))).toBeCloseTo(
            Number(await marker.getAttribute("cx")),
            3,
        );
        const second = await pointOf(page, 3, 20);
        await page.keyboard.down("Shift");
        await page.mouse.click(box.x + second.px, box.y + second.py);
        await page.keyboard.up("Shift");
        await expect(selected).toHaveCount(2);
        // clicking empty space clears it
        await page.mouse.click(box.x + 4, box.y + 4);
        await expect(selected).toHaveCount(0);
    });

    test("zooms and pans on canvas, with the overlay following", async ({
        page,
    }) => {
        const { root, box } = await open(page, "scatter-300k");
        const paints = () =>
            page.evaluate(
                () =>
                    window.__pocChart?.painter?.get("paint-stats").paints ?? 0,
            );
        const before = await paints();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.wheel(0, -400);
        await expect(root).toHaveAttribute("data-zoomed", "");
        await expect.poll(paints).toBeGreaterThan(before);
        await page.mouse.dblclick(
            box.x + box.width / 2,
            box.y + box.height / 2,
        );
        await expect(root).not.toHaveAttribute("data-zoomed");
    });

    test("a theme switch repaints the canvas from the new tokens, without a reload", async ({
        page,
    }) => {
        await page.emulateMedia({ colorScheme: "light" });
        const { root } = await open(page, "scatter-300k");
        await page.evaluate(() => {
            (window as unknown as { marker: boolean }).marker = true;
        });
        // a point of the first cluster, its square's middle
        const point = await pointOf(page, 0, 10);
        const light = await canvasPixel(page, point.px, point.py);
        expect(light).toBe("rgb(37, 99, 235)");
        // the switch cycles system → light → dark
        await page.getByTestId("theme-switch").click();
        await page.getByTestId("theme-switch").click();
        await expect(page.locator("html")).toHaveAttribute(
            "data-theme",
            "dark",
        );
        await expect
            .poll(() => canvasPixel(page, point.px, point.py))
            .toBe("rgb(96, 165, 250)");
        expect(
            await page.evaluate(
                () => (window as unknown as { marker?: boolean }).marker,
            ),
        ).toBe(true);
        await expect(root.locator('[data-chart-part="canvas"]')).toBeAttached();
    });
});

test.describe("line-1m-canvas", () => {
    test("draws the lines in token mode, and in the app's paint function on request", async ({
        page,
    }) => {
        await page.emulateMedia({ colorScheme: "light" });
        const { root } = await open(page, "line-1m-canvas");
        const canvas = root.locator('[data-chart-part="canvas"]');
        await expect(canvas).toHaveAttribute("data-mode", "tokens");
        // no SVG path for the lines: they are on the canvas
        await expect(root.locator('[data-chart-part="line"]')).toHaveCount(0);
        const inked = () =>
            canvas.evaluate((element) => {
                const target = element as HTMLCanvasElement;
                const { data } = (
                    target.getContext("2d") as CanvasRenderingContext2D
                ).getImageData(0, 0, target.width, target.height);
                let count = 0;
                for (let i = 3; i < data.length; i += 4) {
                    if ((data[i] as number) > 0) count++;
                }
                return count;
            });
        const tokens = await inked();
        expect(tokens).toBeGreaterThan(1000);
        await page.getByTestId("paint-mode").click();
        await expect(canvas).toHaveAttribute("data-mode", "paint");
        // the glow covers more pixels than the bare lines
        await expect.poll(inked).toBeGreaterThan(tokens * 1.5);
    });
});
