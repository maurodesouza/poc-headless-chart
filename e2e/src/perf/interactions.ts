// The scripted interactions of the harness, each for a fixed duration over a target element:
// continuous wheel zoom, drag pan, pointer sweep. They drive the real mouse (CDP input events),
// so the page sees the same events a person makes.
import type { Locator, Page } from "@playwright/test";

export type Interaction = "wheel-zoom" | "drag-pan" | "pointer-sweep";

/** About one input event per frame. */
const STEP_MS = 16;

async function boxOf(target: Locator) {
    const box = await target.boundingBox();
    if (!box) {
        throw new Error("The perf target has no box");
    }
    return box;
}

/** Wheel zoom around the centre: in for the first half, out for the second. */
async function wheelZoom(page: Page, target: Locator, durationMs: number) {
    const box = await boxOf(target);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const start = Date.now();
    while (Date.now() - start < durationMs) {
        const zoomIn = Date.now() - start < durationMs / 2;
        await page.mouse.wheel(0, zoomIn ? -60 : 60);
        await page.waitForTimeout(STEP_MS);
    }
}

/** A drag that swings left and right of the centre (a sine, two periods). */
async function dragPan(page: Page, target: Locator, durationMs: number) {
    const box = await boxOf(target);
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    const start = Date.now();
    while (Date.now() - start < durationMs) {
        const t = (Date.now() - start) / durationMs;
        await page.mouse.move(
            cx + Math.sin(t * Math.PI * 4) * box.width * 0.3,
            cy,
        );
        await page.waitForTimeout(STEP_MS);
    }
    await page.mouse.up();
}

/** The pointer sweeping across the target and back (hover, crosshair, tooltip). */
async function pointerSweep(page: Page, target: Locator, durationMs: number) {
    const box = await boxOf(target);
    const start = Date.now();
    while (Date.now() - start < durationMs) {
        const t = (Date.now() - start) / durationMs;
        const phase = (t * 4) % 2;
        const along = phase < 1 ? phase : 2 - phase;
        await page.mouse.move(
            box.x + 4 + along * (box.width - 8),
            box.y + box.height / 2,
        );
        await page.waitForTimeout(STEP_MS);
    }
}

export const INTERACTIONS: Record<
    Interaction,
    (page: Page, target: Locator, durationMs: number) => Promise<void>
> = {
    "wheel-zoom": wheelZoom,
    "drag-pan": dragPan,
    "pointer-sweep": pointerSweep,
};
