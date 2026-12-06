// Gesture frames of a big scatter on the canvas (Epic F, #33): no zoom or pan step may show the
// last picture stretched or density cells larger than a point. On `scatter-5m` and `scatter-10m`
// (`?renderer=canvas`), at the overview and deep in a sparse area, the last step of a wheel zoom
// and of a drag pan is captured, then the exact frame of the same view once the gesture rests.
// The step fails the check when it lights a pixel the exact frame leaves dark: a stretched picture
// or a cell larger than a point does, a sample of the real points at their true size never does.
// Compared within the same run, never against a stored image (canvas output varies by machine).
import { writeFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import "../perf/page-globals.ts";
import { PLAYGROUND } from "../ports.ts";

/** A capture of the canvas, reduced in the page to what the check needs. */
interface Capture {
    readonly width: number;
    readonly height: number;
    /** 1 per lit pixel (alpha > 0), row-major */
    readonly lit: number[];
    /** the viewport the frame shows */
    readonly viewport: string;
    /** the painter's state when captured */
    readonly previewing: boolean;
    /** the last step's sample level (Epic F; 0: every point) */
    readonly level: number | undefined;
    /** the canvas as a PNG data URL, when asked for (the report's pictures) */
    readonly image?: string;
}

/** Reads the canvas' lit pixels and the viewport, in the frame after the last input. */
const capture = (page: Page, withImage = false): Promise<Capture> =>
    page.evaluate(
        (image) =>
            new Promise<Capture>((resolve, reject) => {
                requestAnimationFrame(() => {
                    const canvas = document.querySelector(
                        '[data-testid="chart"] [data-chart-part="canvas"]',
                    ) as HTMLCanvasElement;
                    const context = canvas?.getContext("2d");
                    if (!context) {
                        reject(new Error("no canvas"));
                        return;
                    }
                    const { data } = context.getImageData(
                        0,
                        0,
                        canvas.width,
                        canvas.height,
                    );
                    const lit: number[] = new Array(
                        canvas.width * canvas.height,
                    );
                    for (let at = 0; at < lit.length; at++) {
                        lit[at] = (data[at * 4 + 3] as number) > 0 ? 1 : 0;
                    }
                    const chart = window.__pocChart;
                    resolve({
                        width: canvas.width,
                        height: canvas.height,
                        lit,
                        viewport: JSON.stringify(
                            chart?.model?.get("viewport") ?? {},
                        ),
                        previewing:
                            chart?.painter?.get("paint-stats").previewing ??
                            false,
                        level: chart?.painter?.get("paint-stats").sampleLevel,
                        ...(image ? { image: canvas.toDataURL() } : {}),
                    });
                });
            }),
        withImage,
    );

/**
 * Waits until the gesture has ended and the painter shows the exact frame of the view at rest
 * (no chunk, no blend).
 */
async function rest(page: Page): Promise<void> {
    await expect
        .poll(
            () =>
                page.evaluate(() => {
                    const chart = window.__pocChart;
                    const stats = chart?.painter?.get("paint-stats");
                    return (
                        chart !== undefined &&
                        !chart.engine.is("zooming") &&
                        !chart.engine.is("panning") &&
                        stats !== undefined &&
                        stats.paints > 0 &&
                        !stats.previewing &&
                        !(stats.pending ?? false) &&
                        !(stats.blending ?? false)
                    );
                }),
            { timeout: 120_000, intervals: [100, 250, 500] },
        )
        .toBe(true);
}

/** The step's pixels the exact frame leaves dark, and the step's lit pixels. */
function compare(step: Capture, exact: Capture) {
    expect(step.viewport).toBe(exact.viewport);
    expect(step.width).toBe(exact.width);
    let stray = 0;
    let lit = 0;
    const level = step.level;
    for (let at = 0; at < step.lit.length; at++) {
        if (step.lit[at] !== 1) continue;
        lit++;
        if (exact.lit[at] !== 1) stray++;
    }
    return { stray, lit, level };
}

/** The plot's box on the page. */
async function plotBox(page: Page) {
    const box = await page
        .getByTestId("chart")
        .locator('[data-chart-part="plot"]')
        .boundingBox();
    if (!box) throw new Error("no plot box");
    return box;
}

/** Wheel notches at a point of the plot; returns the last step's capture. */
async function wheelSteps(
    page: Page,
    at: { x: number; y: number },
    notches: number,
    deltaY: number,
    withImage = false,
): Promise<Capture> {
    await page.mouse.move(at.x, at.y);
    for (let notch = 0; notch < notches - 1; notch++) {
        await page.mouse.wheel(0, deltaY);
        await page.waitForTimeout(16);
    }
    await page.mouse.wheel(0, deltaY);
    return capture(page, withImage);
}

/** A drag across the plot; returns the capture of the last step, before the button goes up. */
async function dragSteps(
    page: Page,
    from: { x: number; y: number },
    by: { x: number; y: number },
    steps: number,
): Promise<Capture> {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let step = 1; step <= steps; step++) {
        await page.mouse.move(
            from.x + (by.x * step) / steps,
            from.y + (by.y * step) / steps,
        );
        await page.waitForTimeout(16);
    }
    const last = await capture(page);
    await page.mouse.up();
    return last;
}

/**
 * Opens a scenario on the canvas and waits for its exact frame and its idle work (the scatter
 * index of Epic F; on a page without its stats, the hit index).
 */
async function open(page: Page, scenario: string): Promise<void> {
    await page.goto(`${PLAYGROUND}/${scenario}?renderer=canvas`);
    await page.waitForFunction(() => window.__pocFirstRender !== undefined, {
        timeout: 120_000,
    });
    await rest(page);
    await expect
        .poll(
            () =>
                page.evaluate(() => {
                    const chart = window.__pocChart;
                    const ready = chart?.painter?.get("paint-stats").stepsReady;
                    return ready ?? chart?.engine.is("hit-ready") ?? false;
                }),
            { timeout: 120_000, intervals: [250, 500, 1000] },
        )
        .toBe(true);
    // the rest of the idle work (Epic E's pyramid): a moment of a quiet page
    await page.waitForTimeout(1000);
}

/** A sparse spot of the exact frame: a lit pixel with few lit pixels around it, in CSS px. */
async function sparseSpot(page: Page): Promise<{ x: number; y: number }> {
    const frame = await capture(page);
    const radius = 12;
    const { width, height, lit } = frame;
    // lit pixels summed over every rectangle from the origin, for the count around each pixel
    const sums = new Float64Array((width + 1) * (height + 1));
    for (let y = 0; y < height; y++) {
        let row = 0;
        for (let x = 0; x < width; x++) {
            row += lit[y * width + x] ?? 0;
            sums[(y + 1) * (width + 1) + x + 1] =
                (sums[y * (width + 1) + x + 1] as number) + row;
        }
    }
    const around = (x: number, y: number) => {
        const x0 = x - radius;
        const x1 = x + radius + 1;
        const y0 = y - radius;
        const y1 = y + radius + 1;
        return (
            (sums[y1 * (width + 1) + x1] as number) -
            (sums[y0 * (width + 1) + x1] as number) -
            (sums[y1 * (width + 1) + x0] as number) +
            (sums[y0 * (width + 1) + x0] as number)
        );
    };
    let best: { x: number; y: number; around: number } | undefined;
    // the loneliest lit pixel, away from the plot's edges
    for (let y = radius * 3; y < height - radius * 3; y++) {
        for (let x = radius * 3; x < width - radius * 3; x++) {
            if (lit[y * width + x] !== 1) continue;
            const count = around(x, y);
            if (!best || count < best.around) best = { x, y, around: count };
        }
    }
    if (!best) throw new Error("no lit pixel");
    const canvasBox = await page
        .getByTestId("chart")
        .locator('[data-chart-part="canvas"]')
        .boundingBox();
    if (!canvasBox) throw new Error("no canvas box");
    const scale = frame.width / canvasBox.width;
    return {
        x: canvasBox.x + best.x / scale,
        y: canvasBox.y + best.y / scale,
    };
}

for (const scenario of ["scatter-5m", "scatter-10m"]) {
    test.describe(`${scenario}: gesture frames on the canvas`, () => {
        test("draw real points at their true size, at the overview and deep in a sparse area", async ({
            page,
        }) => {
            test.setTimeout(600_000);
            await open(page, scenario);
            const box = await plotBox(page);
            const centre = {
                x: box.x + box.width / 2,
                y: box.y + box.height / 2,
            };
            const results: Record<string, { stray: number; lit: number }> = {};
            // the overview: a short wheel zoom, then a drag pan
            const zoom = await wheelSteps(page, centre, 3, -40);
            await rest(page);
            results["overview zoom"] = compare(zoom, await capture(page));
            const pan = await dragSteps(page, centre, { x: -60, y: 20 }, 6);
            await rest(page);
            results["overview pan"] = compare(pan, await capture(page));

            // deep in a sparse area: wheel in on a lone point, then pan around it
            const spot = await sparseSpot(page);
            for (let round = 0; round < 3; round++) {
                await wheelSteps(page, spot, 8, -120);
                await rest(page);
            }
            // for the report (docs/reports): the step's canvas and the exact one, when a
            // folder is named
            const shots = process.env.GESTURE_FRAMES_SHOTS;
            const deepZoom = await wheelSteps(page, spot, 4, -60, !!shots);
            await rest(page);
            const deepExact = await capture(page, !!shots);
            if (shots) {
                for (const [name, frame] of [
                    ["step", deepZoom],
                    ["exact", deepExact],
                ] as const) {
                    writeFileSync(
                        `${shots}/${scenario}-deep-zoom-${name}.png`,
                        Buffer.from(
                            (frame.image ?? "").split(",")[1] ?? "",
                            "base64",
                        ),
                    );
                }
            }
            results["deep zoom"] = compare(deepZoom, deepExact);
            const deepPan = await dragSteps(page, spot, { x: 45, y: -25 }, 6);
            await rest(page);
            results["deep pan"] = compare(deepPan, await capture(page));

            console.log(`${scenario} gesture frames`, JSON.stringify(results));
            for (const [name, result] of Object.entries(results)) {
                // the step showed points, and none where the exact frame has none
                expect(result.lit, name).toBeGreaterThan(0);
                expect(result.stray, name).toBe(0);
            }
        });
    });
}
