// Q8, the 3D family in the built playground: the scatter and the surface drawn by WebGL (a
// screenshot smoke test: the scene's colours reach the screen), the walk and the camera by
// keyboard with the app's sentences, a drag to orbit kept by undo and the URL, hover from the
// projected index, axe clean.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import "../perf/page-globals.ts";
import { PLAYGROUND } from "../ports.ts";

async function card(page: Page, id: string) {
    const section = page.getByTestId(`chart-${id}`);
    return {
        section,
        plot: section.locator('[data-chart-part="plot"]'),
        region: section.getByTestId("live-region"),
    };
}

const camera = (page: Page) =>
    page.evaluate(
        () => window.__pocChart?.model?.get("chart-state").camera ?? null,
    );

/** How many pixels of a screenshot are coloured (saturated), decoded by the page itself. */
async function colouredPixels(page: Page, target: Locator): Promise<number> {
    const png = (await target.screenshot({ animations: "disabled" })).toString(
        "base64",
    );
    return page.evaluate(async (data) => {
        const blob = await (
            await fetch(`data:image/png;base64,${data}`)
        ).blob();
        const bitmap = await createImageBitmap(blob);
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const context = canvas.getContext("2d");
        if (!context) return 0;
        context.drawImage(bitmap, 0, 0);
        const pixels = context.getImageData(
            0,
            0,
            bitmap.width,
            bitmap.height,
        ).data;
        let count = 0;
        for (let i = 0; i < pixels.length; i += 4) {
            const r = pixels[i] as number;
            const g = pixels[i + 1] as number;
            const b = pixels[i + 2] as number;
            if (Math.max(r, g, b) - Math.min(r, g, b) > 60) count++;
        }
        return count;
    }, png);
}

async function painted(page: Page) {
    await expect
        .poll(() =>
            page.evaluate(() => {
                const stats = window.__pocChart?.painter?.get("paint-stats");
                return stats?.supported === true && (stats?.paints ?? 0) > 0;
            }),
        )
        .toBe(true);
}

test.describe("scatter-3d", () => {
    test.beforeEach(async ({ page }) => {
        await page.goto(`${PLAYGROUND}/scatter-3d`);
        await painted(page);
    });

    test("WebGL draws the scene: its colours reach the screen, and turn with the camera", async ({
        page,
    }) => {
        const chart = page.getByTestId("chart-scatter-3d").getByTestId("chart");
        const before = await colouredPixels(page, chart);
        expect(before).toBeGreaterThan(1500);
        const scatter = await card(page, "scatter-3d");
        await scatter.plot.focus();
        await page.keyboard.press("Shift+ArrowRight");
        await expect
            .poll(() => colouredPixels(page, chart))
            .toBeGreaterThan(1500);
        expect(
            await page
                .locator('[data-chart-part="guide"][data-kind="box"]')
                .count(),
        ).toBe(12);
    });

    test("the walk and the camera by keyboard, each announced", async ({
        page,
    }) => {
        const scatter = await card(page, "scatter-3d");
        await scatter.plot.focus();
        await page.keyboard.press("ArrowRight");
        await expect(scatter.region).toHaveText(
            /^Cluster A, x [-\d.]+, y [-\d.]+, z [-\d.]+\. Point 1 of 500\.$/,
        );
        await page.keyboard.press("ArrowDown");
        await expect(scatter.region).toHaveText(/^Cluster B, /);
        await page.keyboard.press("Enter");
        await expect(scatter.region).toHaveText("1 selected.");
        await page.keyboard.press("Shift+ArrowRight");
        await expect(scatter.region).toHaveText(
            /^Turned to 52°, looking down 26°, distance 4\.6\.$/,
        );
        await page.keyboard.press("-");
        await expect(scatter.region).toHaveText(/distance 5\.8\.$/);
        await page.keyboard.press("0");
        await expect.poll(() => camera(page)).toBeNull();
    });

    test("a drag orbits in one commit, kept by undo and the URL; hover shows a point", async ({
        page,
    }) => {
        const scatter = await card(page, "scatter-3d");
        const box = await scatter.plot.boundingBox();
        if (!box) throw new Error("no plot");
        await page.mouse.move(box.x + 60, box.y + 60);
        await page.mouse.down();
        await page.mouse.move(box.x + 180, box.y + 90, { steps: 6 });
        await page.mouse.up();
        const turned = await camera(page);
        expect(turned).not.toBeNull();
        await expect(page.getByTestId("steps")).toHaveText("1 steps");
        expect(page.url()).toMatch(/camera=/);
        const url = page.url();
        await page.reload();
        await painted(page);
        await expect
            .poll(async () => (await camera(page))?.yaw)
            .toBe(turned?.yaw);
        expect(page.url()).toBe(url);
        await page.getByTestId("undo").click();
        await expect.poll(() => camera(page)).toBeNull();
        const anchor = await page.evaluate(() => {
            const marks =
                window.__pocChart?.engine.get("view").layout?.marks ?? [];
            const mark = marks[marks.length - 1];
            return mark ? { x: mark.x, y: mark.y } : null;
        });
        if (!anchor) throw new Error("no mark");
        await page.mouse.move(box.x + anchor.x, box.y + anchor.y);
        await expect(
            scatter.section.locator('[data-chart-part="tooltip"]'),
        ).toHaveText(/^Cluster [ABC] x /);
    });

    test("no axe violation, with a focus and the table open", async ({
        page,
    }) => {
        const scatter = await card(page, "scatter-3d");
        await scatter.plot.focus();
        await page.keyboard.press("ArrowRight");
        await scatter.section
            .getByTestId("data-table")
            .locator("summary")
            .click();
        const results = await new AxeBuilder({ page }).analyze();
        expect(results.violations).toEqual([]);
    });
});

test.describe("surface-3d", () => {
    test("WebGL draws the surface; the grid by keyboard; no axe violation", async ({
        page,
    }) => {
        await page.goto(`${PLAYGROUND}/surface-3d`);
        await painted(page);
        const chart = page.getByTestId("chart-surface-3d").getByTestId("chart");
        expect(await colouredPixels(page, chart)).toBeGreaterThan(5000);
        const surface = await card(page, "surface-3d");
        await surface.plot.focus();
        await page.keyboard.press("ArrowRight");
        await expect(surface.region).toHaveText(
            /^Row 1, column 1: height [-\d.]+ at x -3, z -3\.$/,
        );
        await page.keyboard.press("ArrowRight");
        await page.keyboard.press("ArrowDown");
        await expect(surface.region).toHaveText(/^Row 2, column 2: /);
        await surface.section
            .getByTestId("data-table")
            .locator("summary")
            .click();
        const results = await new AxeBuilder({ page }).analyze();
        expect(results.violations).toEqual([]);
    });
});
