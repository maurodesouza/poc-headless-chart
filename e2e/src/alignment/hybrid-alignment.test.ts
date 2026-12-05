// Q3: the canvas and the SVG layer draw the same series at the same device pixels. The scenario
// draws one series on the canvas (red) and in SVG over it (blue); each layer is screenshotted
// alone and compared: every solid pixel of one stroke must have ink of the other within 1 device
// pixel, and the strokes' centres per column must agree within 1 device pixel at the 95th
// percentile (a column through a near-vertical run moves its centre with any end pixel), at DPR 1
// and 2, at rest and after a zoom; and mid-zoom: the canvas' preview of a wheel step (its last
// exact frame transformed) against the SVG of the same step and against the exact frame that
// follows it, where positions must agree within 1 device pixel (median column) and ink within
// PREVIEW_INK (docs/plan.md, Q3; docs/decisions.md). The measured numbers are logged for the
// reports.
import { expect, type Page, test } from "@playwright/test";
import "../perf/page-globals.ts";
import { PLAYGROUND } from "../ports.ts";
import { alignment, compareStrokes, screenshotOf } from "./pixels.ts";

/** The canvas' pixels over the plot, on white, as base64 PNG (what `compareStrokes` reads). */
async function canvasOverPlot(page: Page): Promise<string> {
    return page.evaluate(async () => {
        const root = document.querySelector('[data-testid="chart"]');
        const canvas = root?.querySelector("canvas");
        const plot = root?.querySelector('[data-chart-part="plot"]');
        if (!canvas || !plot) throw new Error("no canvas or plot");
        const from = canvas.getBoundingClientRect();
        const to = plot.getBoundingClientRect();
        const ratio = canvas.width / from.width;
        const x = Math.round((to.left - from.left) * ratio);
        const y = Math.round((to.top - from.top) * ratio);
        const width = Math.round(to.width * ratio);
        const height = Math.round(to.height * ratio);
        const out = new OffscreenCanvas(width, height);
        const context = out.getContext(
            "2d",
        ) as OffscreenCanvasRenderingContext2D;
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, width, height);
        context.drawImage(canvas, x, y, width, height, 0, 0, width, height);
        const blob = await out.convertToBlob({ type: "image/png" });
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let binary = "";
        for (const byte of bytes) binary += String.fromCharCode(byte);
        return btoa(binary);
    });
}

/**
 * One wheel step in the page (a trusted-enough `WheelEvent` on the plot), then the canvas as the
 * preview left it, read in the frame it was painted, before the exact repaint.
 */
async function previewOfWheelStep(page: Page) {
    const previewing = await page.evaluate(async () => {
        const plot = document.querySelector(
            '[data-testid="chart"] [data-chart-part="plot"]',
        );
        if (!plot) throw new Error("no plot");
        const box = plot.getBoundingClientRect();
        plot.dispatchEvent(
            new WheelEvent("wheel", {
                deltaY: -60,
                clientX: box.left + box.width * 0.4,
                clientY: box.top + box.height / 2,
                bubbles: true,
                cancelable: true,
            }),
        );
        // the engine's frame applies the step and the painter previews it in that frame
        await new Promise((resolve) => requestAnimationFrame(resolve));
        return window.__pocChart?.painter?.get("paint-stats").previewing;
    });
    const preview = await canvasOverPlot(page);
    return { previewing, preview };
}

/**
 * How far a preview's ink may stand from the exact frame's, in device pixels. The preview is the
 * last exact frame stretched: its positions are exact (the axes' transform), but its min-max
 * columns were drawn at the coarser zoom, so on a steep run (the line's first column most of all)
 * a column can reach a few pixels past the finer one, until the exact repaint two frames later.
 */
const PREVIEW_INK = 4;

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

            // mid-zoom: the preview of one more wheel step against the SVG of that step
            await page.getByTestId("show-canvas").click();
            const { previewing, preview } = await previewOfWheelStep(page);
            expect(previewing).toBe(true);
            await page.getByTestId("show-svg").click();
            const svg = await screenshotOf(
                root.locator('[data-chart-part="plot"]'),
            );
            const mid = await compareStrokes(page, preview, svg);
            console.log(
                `DPR ${deviceScaleFactor} mid-zoom preview`,
                JSON.stringify(mid),
            );
            // and against the exact frame the painter settles on
            await expect
                .poll(() =>
                    page.evaluate(
                        () =>
                            window.__pocChart?.painter?.get("paint-stats")
                                .previewing,
                    ),
                )
                .toBe(false);
            const settled = await compareStrokes(
                page,
                preview,
                await canvasOverPlot(page),
            );
            console.log(
                `DPR ${deviceScaleFactor} preview against its exact frame`,
                JSON.stringify(settled),
            );
            // positions: exact (half the columns within a device pixel); ink: within PREVIEW_INK
            expect(mid.centreOffset.p50).toBeLessThanOrEqual(1);
            expect(mid.distance).toBeLessThanOrEqual(PREVIEW_INK);
            expect(settled.centreOffset.p50).toBeLessThanOrEqual(1);
            expect(settled.distance).toBeLessThanOrEqual(PREVIEW_INK);
            await page.getByTestId("show-both").click();
        });
    });
}
