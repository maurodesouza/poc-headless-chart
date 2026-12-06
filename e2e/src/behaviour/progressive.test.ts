// Big scatter on the canvas (Epic E, #28; Epic F, #32), on `scatter-1m` with the progressive path
// from 100 000 points (`?progressive=`), so CI reaches it without 10 M points: the exact frame is
// painted a chunk at a time, gesture steps are drawn from the points in view (all of them or a
// sample), and when the gesture rests the canvas settles on the very pixels a direct paint of the
// same view gives.
import { expect, type Page, test } from "@playwright/test";
import "../perf/page-globals.ts";
import { PLAYGROUND } from "../ports.ts";

const stats = (page: Page) =>
    page.evaluate(() => {
        const painted = window.__pocChart?.painter?.get("paint-stats");
        return {
            paints: painted?.paints ?? 0,
            pending: painted?.pending ?? false,
            previewing: painted?.previewing ?? false,
            blending: painted?.blending ?? false,
            pyramidFrames: painted?.pyramidFrames ?? 0,
            pointSteps:
                (painted?.exactSteps ?? 0) + (painted?.sampledSteps ?? 0),
            stepsReady: painted?.stepsReady ?? false,
        };
    });

/** A hash of the canvas' pixels (its whole backing store). */
const canvasHash = (page: Page) =>
    page.evaluate(() => {
        const canvas = document.querySelector(
            '[data-testid="chart"] canvas',
        ) as HTMLCanvasElement | null;
        const context = canvas?.getContext("2d");
        if (!canvas || !context) throw new Error("no canvas");
        const { data } = context.getImageData(
            0,
            0,
            canvas.width,
            canvas.height,
        );
        let hash = 2166136261;
        for (let i = 0; i < data.length; i++) {
            hash ^= data[i] as number;
            hash = Math.imul(hash, 16777619);
        }
        return `${canvas.width}x${canvas.height}:${hash >>> 0}`;
    });

async function open(page: Page, progressive: string) {
    await page.goto(
        `${PLAYGROUND}/scatter-1m?renderer=canvas&progressive=${progressive}`,
    );
    await page.waitForFunction(() => window.__pocFirstRender !== undefined);
    await expect
        .poll(async () => {
            const now = await stats(page);
            return now.paints > 0 && !now.pending;
        })
        .toBe(true);
}

test.describe("scatter-1m: the canvas' progressive path", () => {
    test("draws gesture steps from the points and settles on the direct paint's pixels", async ({
        page,
        context,
    }) => {
        await open(page, "100000");
        // the scatter index and its sample order are built in idle time after the first frames
        await expect
            .poll(async () => (await stats(page)).stepsReady, {
                timeout: 60_000,
            })
            .toBe(true);
        const plot = page
            .getByTestId("chart")
            .locator('[data-chart-part="plot"]');
        const box = await plot.boundingBox();
        if (!box) throw new Error("no plot box");
        await page.mouse.move(box.x + box.width * 0.4, box.y + box.height / 2);
        // every step from the points in view, never the last picture scaled
        for (let step = 0; step < 24; step++) {
            await page.mouse.wheel(0, -120);
            await page.waitForTimeout(30);
        }
        await expect
            .poll(async () => (await stats(page)).pointSteps)
            .toBeGreaterThan(0);
        expect((await stats(page)).stepsReady).toBe(true);
        // the gesture rests: the exact frame, complete and blended in
        await expect
            .poll(async () => {
                const now = await stats(page);
                return !now.previewing && !now.pending && !now.blending;
            })
            .toBe(true);
        const viewport = await page.evaluate(
            () => window.__pocChart?.model?.get("viewport").x,
        );
        expect(viewport).toBeDefined();
        const settled = await canvasHash(page);

        // the same view, painted directly
        const direct = await context.newPage();
        await open(direct, "off");
        await direct.evaluate((domain) => {
            window.__pocChart?.model?.run("viewport.zoom", {
                axisId: "x",
                domain: domain as [number, number],
            });
        }, viewport);
        await expect.poll(() => canvasHash(direct)).toBe(settled);
        expect((await stats(direct)).pyramidFrames).toBe(0);
    });
});

declare global {
    interface Window {
        /** the idle callbacks held back by the test's init script */
        __heldIdle?: IdleRequestCallback[];
    }
}

test.describe("scatter-1m: the hit index after the first frame", () => {
    test("a hover before the index is ready shows nothing, and the hover comes once it is", async ({
        page,
    }) => {
        // the page's idle time held back: the deferred index waits until the test lets it go
        await page.addInitScript(() => {
            const held: IdleRequestCallback[] = [];
            window.__heldIdle = held;
            window.requestIdleCallback = (callback) => {
                held.push(callback);
                return held.length;
            };
            window.cancelIdleCallback = () => {};
        });
        await page.goto(`${PLAYGROUND}/scatter-1m?renderer=canvas`);
        await page.waitForFunction(() => window.__pocFirstRender !== undefined);
        const root = page.getByTestId("chart");
        const box = await root
            .locator('[data-chart-part="plot"]')
            .boundingBox();
        if (!box) throw new Error("no plot box");
        expect(
            await page.evaluate(() =>
                window.__pocChart?.engine.is("hit-ready"),
            ),
        ).toBe(false);
        const point = await page.evaluate(() => {
            const series = window.__pocChart?.engine.get("view").series[0];
            if (!series) throw new Error("no series");
            return {
                px: series.points[20] as number,
                py: series.points[21] as number,
            };
        });
        await page.mouse.move(box.x + point.px, box.y + point.py);
        await page.mouse.move(box.x + point.px + 1, box.y + point.py);
        await page.waitForTimeout(300);
        const marker = root.locator('[data-chart-part="crosshair-marker"]');
        await expect(marker).toHaveCount(0);
        await expect(page.getByTestId("tooltip")).toBeHidden();
        // a click before the index is ready selects nothing
        await page.mouse.click(box.x + point.px + 1, box.y + point.py);
        await expect(
            root.locator(
                '[data-chart-part="selected-points"] [data-chart-part="point"]',
            ),
        ).toHaveCount(0);
        // the idle time comes: the index is built, and the pointer's hover with it
        await page.evaluate(async () => {
            const deadline = {
                didTimeout: false,
                timeRemaining: () => 50,
            } as IdleDeadline;
            for (let round = 0; round < 1000; round++) {
                const held = window.__heldIdle ?? [];
                if (window.__pocChart?.engine.is("hit-ready")) return;
                const next = held.splice(0);
                for (const callback of next) callback(deadline);
                await new Promise((resolve) => setTimeout(resolve, 0));
            }
        });
        await expect
            .poll(() =>
                page.evaluate(() => window.__pocChart?.engine.is("hit-ready")),
            )
            .toBe(true);
        await expect(marker).toHaveCount(1);
    });
});
