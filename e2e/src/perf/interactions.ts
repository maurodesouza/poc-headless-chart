// The scripted interactions of the harness, each for a fixed duration over a target element:
// continuous wheel zoom, drag pan, pointer sweep. They drive real input (CDP
// `Input.dispatchMouseEvent`), so the page sees the events a person makes, at a steady 60 per
// second: each event is sent without waiting for the page to acknowledge the last one, as a
// trackpad or a mouse keeps sending while the page is busy (Chromium coalesces what queues up).
// Waiting for every acknowledgement (Epic B's harness) sent about 20 events a second, so a page
// was measured changing three times slower than a person drives it.
import type { CDPSession, Locator, Page } from "@playwright/test";

export type Interaction = "wheel-zoom" | "drag-pan" | "pointer-sweep";

/** One input event per frame at 60 Hz. */
const STEP_MS = 1000 / 60;

/**
 * Wheel pixels per event: 20 a frame is a trackpad's steady scroll, and keeps a 5 s zoom within
 * the data (60 a frame, Epic B's notch at 20 events a second, would reach the minimum span in a
 * second at 60 events a second, and the frames after it would draw nothing new).
 */
const WHEEL_DELTA = 20;

async function boxOf(target: Locator) {
    const box = await target.boundingBox();
    if (!box) {
        throw new Error("The perf target has no box");
    }
    return box;
}

interface MouseEvent {
    readonly type: "mouseMoved" | "mouseWheel";
    readonly x: number;
    readonly y: number;
    readonly deltaX?: number;
    readonly deltaY?: number;
    readonly button?: "left";
    readonly buttons?: number;
}

/**
 * Sends `eventAt(elapsed)` every frame for `durationMs`, never waiting for an acknowledgement;
 * resolves when every event was delivered.
 */
async function stream(
    cdp: CDPSession,
    durationMs: number,
    eventAt: (elapsedMs: number) => MouseEvent,
): Promise<void> {
    const sent: Promise<unknown>[] = [];
    const started = performance.now();
    await new Promise<void>((resolve) => {
        let step = 0;
        const next = () => {
            const elapsed = performance.now() - started;
            if (elapsed >= durationMs) {
                resolve();
                return;
            }
            sent.push(
                cdp
                    .send("Input.dispatchMouseEvent", eventAt(elapsed))
                    .catch(() => undefined),
            );
            step += 1;
            // the next event at its slot on the 60 Hz grid, whatever this one cost
            setTimeout(
                next,
                Math.max(0, started + step * STEP_MS - performance.now()),
            );
        };
        next();
    });
    await Promise.all(sent);
}

/** Wheel zoom around the centre: in for the first half, out for the second. */
async function wheelZoom(
    page: Page,
    cdp: CDPSession,
    target: Locator,
    durationMs: number,
) {
    const box = await boxOf(target);
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await stream(cdp, durationMs, (elapsed) => ({
        type: "mouseWheel",
        x,
        y,
        deltaX: 0,
        deltaY: elapsed < durationMs / 2 ? -WHEEL_DELTA : WHEEL_DELTA,
    }));
}

/** A drag that swings left and right of the centre (a sine, two periods). */
async function dragPan(
    page: Page,
    cdp: CDPSession,
    target: Locator,
    durationMs: number,
) {
    const box = await boxOf(target);
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.mouse.move(cx, cy);
    await cdp.send("Input.dispatchMouseEvent", {
        type: "mousePressed",
        x: cx,
        y: cy,
        button: "left",
        buttons: 1,
        clickCount: 1,
    });
    let last = cx;
    await stream(cdp, durationMs, (elapsed) => {
        last =
            cx +
            Math.sin((elapsed / durationMs) * Math.PI * 4) * box.width * 0.3;
        return {
            type: "mouseMoved",
            x: last,
            y: cy,
            button: "left",
            buttons: 1,
        };
    });
    await cdp.send("Input.dispatchMouseEvent", {
        type: "mouseReleased",
        x: last,
        y: cy,
        button: "left",
        buttons: 0,
        clickCount: 1,
    });
}

/** The pointer sweeping across the target and back (hover, crosshair, tooltip). */
async function pointerSweep(
    page: Page,
    cdp: CDPSession,
    target: Locator,
    durationMs: number,
) {
    const box = await boxOf(target);
    await page.mouse.move(box.x + 4, box.y + box.height / 2);
    await stream(cdp, durationMs, (elapsed) => {
        const phase = ((elapsed / durationMs) * 4) % 2;
        const along = phase < 1 ? phase : 2 - phase;
        return {
            type: "mouseMoved",
            x: box.x + 4 + along * (box.width - 8),
            y: box.y + box.height / 2,
        };
    });
}

export const INTERACTIONS: Record<
    Interaction,
    (
        page: Page,
        cdp: CDPSession,
        target: Locator,
        durationMs: number,
    ) => Promise<void>
> = {
    "wheel-zoom": wheelZoom,
    "drag-pan": dragPan,
    "pointer-sweep": pointerSweep,
};
