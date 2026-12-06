// Gesture steps on the render pipeline (Epic G, #39), the check of Epic F generalized to any
// layout's buffers: on `pipeline-shapes` with a field of 300 000 small points (past a step's
// budget, so a step draws a stable sample), the last step of a wheel zoom and of a drag pan on the
// canvas buffer painter is captured, then the exact frame of the same view at rest. The step
// fails when it lights a pixel the exact frame leaves dark: a stretched picture would, a sample
// of the real marks at their true size never does. Compared within the same run.
import { expect, type Page, test } from "@playwright/test";
import "../perf/page-globals.ts";
import { PLAYGROUND } from "../ports.ts";

interface Capture {
    readonly width: number;
    readonly height: number;
    /** 1 per lit pixel (alpha > 0), row-major */
    readonly lit: number[];
    readonly viewport: string;
}

const capture = (page: Page): Promise<Capture> =>
    page.evaluate(
        () =>
            new Promise<Capture>((resolve, reject) => {
                requestAnimationFrame(() => {
                    const canvas = document.querySelector(
                        '[data-testid="chart"] [data-chart-part="marks-canvas"]',
                    ) as HTMLCanvasElement | null;
                    const context = canvas?.getContext("2d");
                    if (!canvas || !context) {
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
                    resolve({
                        width: canvas.width,
                        height: canvas.height,
                        lit,
                        viewport: JSON.stringify(
                            window.__pocChart?.model?.get("viewport") ?? {},
                        ),
                    });
                });
            }),
    );

/** Waits for the gesture's end and the exact frame (no chunk, no blend under way). */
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
                        !(stats.pending ?? false)
                    );
                }),
            { timeout: 120_000, intervals: [100, 250, 500] },
        )
        .toBe(true);
}

const sampledSteps = (page: Page) =>
    page.evaluate(
        () =>
            (
                window.__pocChart?.painter?.get("paint-stats") as
                    | { sampledSteps?: number }
                    | undefined
            )?.sampledSteps ?? 0,
    );

function compare(step: Capture, exact: Capture) {
    expect(step.viewport).toBe(exact.viewport);
    expect(step.width).toBe(exact.width);
    let stray = 0;
    let lit = 0;
    for (let at = 0; at < step.lit.length; at++) {
        if (step.lit[at] !== 1) continue;
        lit++;
        if (exact.lit[at] !== 1) stray++;
    }
    return { stray, lit };
}

test("pipeline gesture steps draw real marks at their true size", async ({
    page,
}) => {
    test.setTimeout(300_000);
    await page.goto(
        `${PLAYGROUND}/pipeline-shapes?renderer=canvas&points=300000`,
    );
    await page.waitForFunction(() => window.__pocFirstRender !== undefined, {
        timeout: 120_000,
    });
    await rest(page);
    const box = await page
        .getByTestId("chart")
        .locator('[data-chart-part="plot"]')
        .boundingBox();
    if (!box) throw new Error("no plot box");
    const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const results: Record<string, { stray: number; lit: number }> = {};

    // a wheel zoom: the last notch's step, then the exact frame
    await page.mouse.move(centre.x, centre.y);
    for (let notch = 0; notch < 3; notch++) {
        await page.mouse.wheel(0, -40);
        await page.waitForTimeout(16);
    }
    const zoomStep = await capture(page);
    await rest(page);
    results.zoom = compare(zoomStep, await capture(page));

    // a drag pan: the last move's step, before the button goes up
    await page.mouse.move(centre.x, centre.y);
    await page.mouse.down();
    for (let step = 1; step <= 6; step++) {
        await page.mouse.move(centre.x - step * 10, centre.y + step * 3);
        await page.waitForTimeout(16);
    }
    const panStep = await capture(page);
    await page.mouse.up();
    await rest(page);
    results.pan = compare(panStep, await capture(page));

    const sampled = await sampledSteps(page);
    console.log(
        "pipeline gesture frames",
        JSON.stringify({ ...results, sampledSteps: sampled }),
    );
    for (const [name, result] of Object.entries(results)) {
        expect(result.lit, name).toBeGreaterThan(0);
        expect(result.stray, name).toBe(0);
    }
});
