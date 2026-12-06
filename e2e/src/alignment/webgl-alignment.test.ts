// Q3 for the WebGL painter: the scenario's red layer drawn by WebGL (`?renderer=webgl`) and the
// blue SVG stroke over it fall on the same pixels, at DPR 1 and 2, at rest and after a zoom, by
// the canvas' rule (every solid pixel of one stroke has ink of the other within the tolerance,
// the per-column centres agree within it at the 95th percentile). Zoomed in, both draw every
// point and the tolerance is 1 device pixel. At rest the SVG draws its min-max path, downsampled
// per CSS pixel, where WebGL draws every segment of the data: the two agree per CSS pixel, so the
// tolerance is one CSS pixel plus a device pixel of anti-aliasing (2 device pixels at DPR 1, 3 at
// DPR 2; docs/decisions.md). The measured numbers
// are logged for the reports. The plot's outer 2 CSS pixels are left out: WebGL draws the segment
// that enters the plot from a point outside it (clipped by the scissor), the view's SVG path
// starts at the first point inside.
import { expect, test } from "@playwright/test";
import "../perf/page-globals.ts";
import { PLAYGROUND } from "../ports.ts";
import { alignment } from "./pixels.ts";

/** The scenario's start and end insets, plus the 2 CSS pixels of an entering segment. */
const EDGE_CSS = 16 + 2;

for (const deviceScaleFactor of [1, 2]) {
    test.describe(`WebGL alignment at DPR ${deviceScaleFactor}`, () => {
        test.use({ deviceScaleFactor, colorScheme: "light" });

        test("WebGL and SVG strokes coincide, within a CSS pixel at rest and a device pixel zoomed", async ({
            page,
        }) => {
            await page.goto(`${PLAYGROUND}/hybrid-alignment?renderer=webgl`);
            const root = page.getByTestId("chart");
            await expect(root).toHaveAttribute("data-renderer", "webgl");
            await expect(
                root.locator('[data-chart-part="line"]'),
            ).toHaveAttribute("d", /^M/);
            await expect
                .poll(() =>
                    page.evaluate(
                        () =>
                            window.__pocChart?.painter?.get("paint-stats")
                                .paints ?? 0,
                    ),
                )
                .toBeGreaterThan(0);
            const box = await root
                .locator('[data-chart-part="plot"]')
                .boundingBox();
            if (!box) throw new Error("no plot box");

            const rest = await alignment(page, EDGE_CSS * deviceScaleFactor);
            console.log(
                `WebGL DPR ${deviceScaleFactor} at rest`,
                JSON.stringify(rest),
            );
            expect(rest.columns).toBeGreaterThan(
                box.width * deviceScaleFactor * 0.9,
            );
            // one CSS pixel (the SVG's downsampling bucket) and a device pixel of anti-aliasing
            const atRest = deviceScaleFactor + 1;
            expect(rest.distance).toBeLessThanOrEqual(atRest);
            expect(rest.centreOffset.p95).toBeLessThanOrEqual(atRest);

            await page.mouse.move(
                box.x + box.width * 0.4,
                box.y + box.height / 2,
            );
            for (let notch = 0; notch < 6; notch++) {
                await page.mouse.wheel(0, -100);
                await page.waitForTimeout(30);
            }
            await expect(root).toHaveAttribute("data-zoomed", "");
            await expect(root).not.toHaveAttribute("data-zooming");
            const zoomed = await alignment(page, EDGE_CSS * deviceScaleFactor);
            console.log(
                `WebGL DPR ${deviceScaleFactor} zoomed`,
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
