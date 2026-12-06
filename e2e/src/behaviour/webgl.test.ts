// The WebGL and worker painters in the built playground (Q7): the scatter points drawn with WebGL
// take the theme's colours on a switch without a reload and zoom without uploading the values
// again; the worker painter draws the same points from a worker, with the same hit-testing.
import { expect, type Page, test } from "@playwright/test";
import "../perf/page-globals.ts";
import { screenPixel } from "../alignment/pixels.ts";
import { PLAYGROUND } from "../ports.ts";

async function open(page: Page, path: string) {
    await page.goto(`${PLAYGROUND}/${path}`);
    await page.waitForFunction(() => window.__pocFirstRender !== undefined);
    const root = page.getByTestId("chart");
    const plot = root.locator('[data-chart-part="plot"]');
    const box = await plot.boundingBox();
    if (!box) throw new Error("no plot box");
    return { root, plot, box };
}

/** A data point of a series, in the page's coordinates (from the engine's view). */
async function pagePointOf(page: Page, seriesIndex: number, index: number) {
    return page.evaluate(
        ([s, i]) => {
            const root = document.querySelector('[data-testid="chart"]');
            const series = window.__pocChart?.engine.get("view").series[s];
            if (!root || !series) throw new Error("no chart");
            const rect = root.getBoundingClientRect();
            return {
                x: rect.left + (series.points[i * 2] as number),
                y: rect.top + (series.points[i * 2 + 1] as number),
            };
        },
        [seriesIndex, index] as const,
    );
}

type Stats = { paints: number; uploads?: number; mode?: string };

const statsOf = (page: Page) =>
    page.evaluate(
        () =>
            window.__pocChart?.painter?.get("paint-stats") as unknown as Stats,
    );

test.describe("scatter with WebGL", () => {
    test("a theme switch repaints the points from the new tokens, without a reload", async ({
        page,
    }) => {
        await page.emulateMedia({ colorScheme: "light" });
        const { root } = await open(page, "scatter-300k?renderer=webgl");
        await expect(root).toHaveAttribute("data-renderer", "webgl");
        await expect(root.locator('[data-chart-part="webgl"]')).toBeAttached();
        await page.evaluate(() => {
            (window as unknown as { marker: boolean }).marker = true;
        });
        // a point of the last cluster: drawn last, so on top of any other
        const point = await pagePointOf(page, 5, 10);
        await expect
            .poll(() => screenPixel(page, point.x, point.y))
            .toBe("rgb(8, 145, 178)");
        await page.getByTestId("theme-switch").click();
        await page.getByTestId("theme-switch").click();
        await expect(page.locator("html")).toHaveAttribute(
            "data-theme",
            "dark",
        );
        // the switch sits below the scenario list, so its click scrolls the page: bring the
        // chart back, and find the point again
        await root.scrollIntoViewIfNeeded();
        await expect
            .poll(async () => {
                const moved = await pagePointOf(page, 5, 10);
                return screenPixel(page, moved.x, moved.y);
            })
            .toBe("rgb(34, 211, 238)");
        expect(
            await page.evaluate(
                () => (window as unknown as { marker?: boolean }).marker,
            ),
        ).toBe(true);
    });

    test("zooms by uniforms: the values are uploaded once", async ({
        page,
    }) => {
        const { root, box } = await open(page, "scatter-300k?renderer=webgl");
        const before = await statsOf(page);
        expect(before.uploads).toBe(6);
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.wheel(0, -400);
        await expect(root).toHaveAttribute("data-zoomed", "");
        await expect
            .poll(async () => (await statsOf(page)).paints)
            .toBeGreaterThan(before.paints);
        expect((await statsOf(page)).uploads).toBe(6);
    });
});

test.describe("scatter in a worker", () => {
    test("paints in the worker, and hovers the real points on the page", async ({
        page,
    }) => {
        const { root, box } = await open(page, "scatter-1m-worker");
        await expect(root).toHaveAttribute("data-renderer", "worker");
        await expect
            .poll(async () => (await statsOf(page)).paints)
            .toBeGreaterThan(0);
        expect((await statsOf(page)).mode).toBe("worker");
        // the canvas is the worker's: the page cannot draw on it any more
        expect(
            await root
                .locator('[data-chart-part="worker-canvas"]')
                .evaluate((canvas) => {
                    try {
                        (canvas as HTMLCanvasElement).getContext("2d");
                        return "page";
                    } catch {
                        return "worker";
                    }
                }),
        ).toBe("worker");
        const point = await pagePointOf(page, 0, 10);
        await page.mouse.move(point.x, point.y);
        await expect(page.getByTestId("tooltip")).toBeVisible();
        // a zoom paints again in the worker
        const before = (await statsOf(page)).paints;
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.wheel(0, -400);
        await expect(root).toHaveAttribute("data-zoomed", "");
        await expect
            .poll(async () => (await statsOf(page)).paints)
            .toBeGreaterThan(before);
    });
});
