// The render pipeline's painters against the direct paint (Epic G, #39): on `pipeline-shapes`,
// each shape kind drawn alone by the canvas buffer painter, the WebGL marks painter and SVG falls
// on the pixels the direct paint of its materialized marks lights (every solid pixel of one has
// ink of the other within 1 device pixel), at DPR 1 and 2, at rest and after a wheel zoom (a
// transform step over the same buffers, then the exact frame at rest). The measured distances
// are logged for the reports. Compared within the same run, never against a stored image.
import { expect, type Page, test } from "@playwright/test";
import "../perf/page-globals.ts";
import { PLAYGROUND } from "../ports.ts";
import { compareStrokes, screenshotOf } from "./pixels.ts";

const KINDS = [
    "arc",
    "rect",
    "circle",
    "polygon",
    "polyline",
    "ribbon",
    "candle",
    "box",
] as const;

const RENDERERS = ["canvas", "webgl", "svg"] as const;

/** The chart's state once it rests: the viewport, for both pictures to show the same view. */
async function settle(page: Page, renderer: string): Promise<string> {
    await expect
        .poll(
            () =>
                page.evaluate((kind) => {
                    const chart = window.__pocChart;
                    if (!chart) return false;
                    if (chart.engine.is("zooming")) return false;
                    if (chart.engine.is("panning")) return false;
                    if (kind === "canvas" || kind === "webgl") {
                        const stats = chart.painter?.get("paint-stats");
                        return (
                            stats !== undefined &&
                            stats.paints > 0 &&
                            !(stats.pending ?? false)
                        );
                    }
                    return true;
                }, renderer),
            { timeout: 60_000, intervals: [100, 250, 500] },
        )
        .toBe(true);
    // two frames: the last paint is on the screen
    await page.evaluate(
        () =>
            new Promise<void>((resolve) =>
                requestAnimationFrame(() =>
                    requestAnimationFrame(() => resolve()),
                ),
            ),
    );
    return page.evaluate(() =>
        JSON.stringify(window.__pocChart?.model?.get("viewport") ?? {}),
    );
}

/** A wheel zoom of a few notches left of the plot's middle. */
async function zoom(page: Page) {
    const box = await page
        .getByTestId("chart")
        .locator('[data-chart-part="plot"]')
        .boundingBox();
    if (!box) throw new Error("no plot box");
    await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.45);
    for (let notch = 0; notch < 3; notch++) {
        await page.mouse.wheel(0, -100);
        await page.waitForTimeout(30);
    }
    await page.mouse.move(0, 0);
}

/** One renderer's picture of one shape kind, at rest and zoomed. */
async function pictures(page: Page, renderer: string, kind: string) {
    await page.goto(
        `${PLAYGROUND}/pipeline-shapes?renderer=${renderer}&kind=${kind}`,
    );
    const root = page.getByTestId("chart");
    await expect(root).toHaveAttribute("data-renderer", renderer);
    await page.waitForFunction(() => window.__pocFirstRender !== undefined, {
        timeout: 60_000,
    });
    await page.mouse.move(0, 0);
    const restView = await settle(page, renderer);
    const rest = await screenshotOf(root);
    await zoom(page);
    const zoomedView = await settle(page, renderer);
    const zoomed = await screenshotOf(root);
    return { rest, zoomed, restView, zoomedView };
}

for (const deviceScaleFactor of [1, 2]) {
    test.describe(`Render pipeline painters at DPR ${deviceScaleFactor}`, () => {
        test.use({ deviceScaleFactor, colorScheme: "light" });

        for (const kind of KINDS) {
            test(`${kind}: canvas, WebGL and SVG light the direct paint's pixels`, async ({
                page,
            }) => {
                test.setTimeout(120_000);
                const direct = await pictures(page, "direct", kind);
                const results: Record<string, number> = {};
                for (const renderer of RENDERERS) {
                    const shot = await pictures(page, renderer, kind);
                    expect(shot.restView).toBe(direct.restView);
                    expect(shot.zoomedView).toBe(direct.zoomedView);
                    const rest = await compareStrokes(
                        page,
                        shot.rest,
                        direct.rest,
                    );
                    const zoomed = await compareStrokes(
                        page,
                        shot.zoomed,
                        direct.zoomed,
                    );
                    results[`${renderer} rest`] = rest.distance;
                    results[`${renderer} zoomed`] = zoomed.distance;
                }
                console.log(
                    `pipeline ${kind} DPR ${deviceScaleFactor}`,
                    JSON.stringify(results),
                );
                for (const [name, distance] of Object.entries(results)) {
                    expect(distance, name).toBeLessThanOrEqual(1);
                }
            });
        }
    });
}
