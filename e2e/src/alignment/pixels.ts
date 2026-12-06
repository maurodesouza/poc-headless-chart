// Pixel sampling for the alignment and theme tests, without an image library: a Playwright
// screenshot (PNG) is decoded by the page's own browser (`createImageBitmap`) and measured there,
// so the test compares exactly what was composited on screen and moves only the numbers.
import type { Locator, Page } from "@playwright/test";

/** A screenshot of an element, as base64 PNG (device pixels). */
export async function screenshotOf(target: Locator): Promise<string> {
    const png = await target.screenshot({ animations: "disabled" });
    return png.toString("base64");
}

export interface Alignment {
    /** columns where both layers have ink */
    readonly columns: number;
    /** per column, the distance between the two strokes' ink-weighted centres (device px) */
    readonly centreOffset: {
        readonly p50: number;
        readonly p95: number;
        readonly max: number;
    };
    /**
     * The farthest a solid pixel of either stroke (ink ≥ 0.5) lies from any inked pixel of the
     * other (ink ≥ 0.2), in device pixels (Chebyshev): 0 when the strokes cover the same pixels,
     * 1 when they differ by at most one pixel of anti-aliasing.
     */
    readonly distance: number;
}

/**
 * Compares two screenshots of one stroke drawn on white (ink = how far a pixel's darkest channel
 * is from white), leaving out `margin` device pixel columns at each side (default none).
 */
export async function compareStrokes(
    page: Page,
    first: string,
    second: string,
    margin = 0,
): Promise<Alignment> {
    return page.evaluate(
        async ([a, b, m]) => {
            const decode = async (base64: string) => {
                const bytes = Uint8Array.from(atob(base64), (c) =>
                    c.charCodeAt(0),
                );
                const bitmap = await createImageBitmap(
                    new Blob([bytes], { type: "image/png" }),
                );
                const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
                const context = canvas.getContext(
                    "2d",
                ) as OffscreenCanvasRenderingContext2D;
                context.drawImage(bitmap, 0, 0);
                const { data, width, height } = context.getImageData(
                    0,
                    0,
                    bitmap.width,
                    bitmap.height,
                );
                const ink = new Float32Array(width * height);
                for (let i = 0; i < ink.length; i++) {
                    ink[i] =
                        (255 -
                            Math.min(
                                data[i * 4] as number,
                                data[i * 4 + 1] as number,
                                data[i * 4 + 2] as number,
                            )) /
                        255;
                }
                return { ink, width, height };
            };
            const one = await decode(a);
            const two = await decode(b);
            const { width, height } = one;
            const centres = (image: typeof one) =>
                Array.from({ length: width }, (_, x) => {
                    let weight = 0;
                    let sum = 0;
                    for (let y = 0; y < height; y++) {
                        const value = image.ink[y * width + x] as number;
                        if (value < 0.1) continue;
                        weight += value;
                        sum += value * y;
                    }
                    return weight > 0 ? sum / weight : Number.NaN;
                });
            const c1 = centres(one);
            const c2 = centres(two);
            const offsets: number[] = [];
            c1.forEach((centre, x) => {
                if (x < m || x >= width - m) return;
                const other = c2[x] as number;
                if (!Number.isNaN(centre) && !Number.isNaN(other)) {
                    offsets.push(Math.abs(centre - other));
                }
            });
            offsets.sort((p, q) => p - q);
            const at = (q: number) =>
                offsets[
                    Math.min(offsets.length - 1, Math.floor(q * offsets.length))
                ] ?? 0;
            /** the farthest solid pixel of `from` from any inked pixel of `to` (up to 4 px) */
            const farthest = (from: typeof one, to: typeof one) => {
                let worst = 0;
                for (let y = 0; y < height; y++) {
                    for (let x = m; x < width - m; x++) {
                        if ((from.ink[y * width + x] as number) < 0.5) continue;
                        let found = 4;
                        for (let r = 0; r < 4 && found === 4; r++) {
                            for (let dy = -r; dy <= r && found === 4; dy++) {
                                for (let dx = -r; dx <= r; dx++) {
                                    const nx = x + dx;
                                    const ny = y + dy;
                                    if (
                                        nx < 0 ||
                                        ny < 0 ||
                                        nx >= width ||
                                        ny >= height
                                    )
                                        continue;
                                    if (
                                        (to.ink[ny * width + nx] as number) >=
                                        0.2
                                    ) {
                                        found = r;
                                        break;
                                    }
                                }
                            }
                        }
                        if (found > worst) worst = found;
                    }
                }
                return worst;
            };
            return {
                columns: offsets.length,
                centreOffset: {
                    p50: at(0.5),
                    p95: at(0.95),
                    max: offsets.at(-1) ?? 0,
                },
                distance: Math.max(farthest(one, two), farthest(two, one)),
            };
        },
        [first, second, margin] as const,
    );
}

/**
 * The hybrid-alignment scenario's two layers, each shown alone, screenshotted, then compared
 * (`margin`: device pixel columns left out at each side).
 */
export async function alignment(page: Page, margin = 0): Promise<Alignment> {
    const plot = page.getByTestId("chart").locator('[data-chart-part="plot"]');
    await page.mouse.move(0, 0);
    await page.getByTestId("show-canvas").click();
    const canvas = await screenshotOf(plot);
    await page.getByTestId("show-svg").click();
    const svg = await screenshotOf(plot);
    await page.getByTestId("show-both").click();
    return compareStrokes(page, canvas, svg, margin);
}

/** The composited colour (`rgb(r, g, b)`) of the device pixel under a page position. */
export async function screenPixel(
    page: Page,
    x: number,
    y: number,
): Promise<string> {
    const png = await page.screenshot({
        clip: { x: Math.floor(x), y: Math.floor(y), width: 1, height: 1 },
        animations: "disabled",
    });
    return page.evaluate(async (base64) => {
        const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes]));
        const out = new OffscreenCanvas(bitmap.width, bitmap.height);
        const context = out.getContext(
            "2d",
        ) as OffscreenCanvasRenderingContext2D;
        context.drawImage(bitmap, 0, 0);
        const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
        return `rgb(${r}, ${g}, ${b})`;
    }, png.toString("base64"));
}
