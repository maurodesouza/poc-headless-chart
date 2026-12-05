// Q3: the canvas and the SVG layer draw the same series at the same device pixels. The scenario
// draws one series on the canvas (red) and in SVG over it (blue); each layer is screenshotted
// alone and compared: every solid pixel of one stroke must have ink of the other within 1 device
// pixel, and the strokes' centres per column must agree within 1 device pixel at the 95th
// percentile (a column through a near-vertical run moves its centre with any end pixel), at DPR 1
// and 2, at rest and after a zoom (docs/plan.md, Q3). The measured numbers are logged for the
// report (docs/reports/canvas.md).
import { expect, type Page, test } from "@playwright/test";
import { PLAYGROUND } from "../ports.ts";
import { type Alignment, compareStrokes, screenshotOf } from "./pixels.ts";

/** Each layer alone, screenshotted, then compared. */
async function alignment(page: Page): Promise<Alignment> {
    const plot = page.getByTestId("chart").locator('[data-chart-part="plot"]');
    await page.mouse.move(0, 0);
    await page.getByTestId("show-canvas").click();
    const canvas = await screenshotOf(plot);
    await page.getByTestId("show-svg").click();
    const svg = await screenshotOf(plot);
    await page.getByTestId("show-both").click();
    return compareStrokes(page, canvas, svg);
}

for (const deviceScaleFactor of [1, 2]) {
    test.describe(`hybrid alignment at DPR ${deviceScaleFactor}`, () => {
        test.use({ deviceScaleFactor, colorScheme: "light" });

        test("canvas and SVG strokes coincide within 1 device pixel, at rest and zoomed", async ({
            page,
        }) => {
            await page.goto(`${PLAYGROUND}/hybrid-alignment`);
            const root = page.getByTestId("chart");
            await expect(
                root.locator('[data-chart-part="line"]'),
            ).toHaveAttribute("d", /^M/);
            await expect(root.locator("canvas")).toHaveAttribute(
                "width",
                /\d+/,
            );

            const rest = await alignment(page);
            console.log(
                `DPR ${deviceScaleFactor} at rest`,
                JSON.stringify(rest),
            );
            const box = await root
                .locator('[data-chart-part="plot"]')
                .boundingBox();
            if (!box) throw new Error("no plot box");
            // most columns hold the stroke in both layers
            expect(rest.columns).toBeGreaterThan(
                box.width * deviceScaleFactor * 0.9,
            );
            expect(rest.distance).toBeLessThanOrEqual(1);
            expect(rest.centreOffset.p95).toBeLessThanOrEqual(1);

            await page.mouse.move(
                box.x + box.width * 0.4,
                box.y + box.height / 2,
            );
            for (let notch = 0; notch < 6; notch++) {
                await page.mouse.wheel(0, -100);
                await page.waitForTimeout(30);
            }
            await expect(root).toHaveAttribute("data-zoomed", "");
            // let the gesture end (its last commit) before sampling
            await expect(root).not.toHaveAttribute("data-zooming");
            const zoomed = await alignment(page);
            console.log(
                `DPR ${deviceScaleFactor} zoomed`,
                JSON.stringify(zoomed),
            );
            expect(zoomed.columns).toBeGreaterThan(
                box.width * deviceScaleFactor * 0.9,
            );
            expect(zoomed.distance).toBeLessThanOrEqual(1);
            expect(zoomed.centreOffset.p95).toBeLessThanOrEqual(1);
        });
    });
}
