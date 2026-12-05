// Token mode's fast path for scatter points: square points written straight into a pixel buffer
// of the plot (one `putImageData` per paint), instead of one path rectangle per point. 300 k
// points as path rectangles cost the 2D context ~19 ms a paint on the maintainer's machine, more
// than a frame; written as pixels they cost a few milliseconds (docs/reports/canvas.md). Squares
// are snapped to whole device pixels: the alignment rule's snapping, done in the painter.

/** An RGBA colour, each channel 0–255, alpha 0–1. */
export type Rgba = readonly [number, number, number, number];

/**
 * A colour as a 2D context normalizes it (`#rrggbb`, or `rgba(r, g, b, a)` for a translucent
 * one), parsed; undefined for anything else (a gradient, a colour space the context keeps as it
 * is), which the painter then draws as paths.
 */
export function parseCanvasColor(value: unknown): Rgba | undefined {
    if (typeof value !== "string") return undefined;
    const hex =
        /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})?$/i.exec(value);
    if (hex) {
        return [
            Number.parseInt(hex[1] as string, 16),
            Number.parseInt(hex[2] as string, 16),
            Number.parseInt(hex[3] as string, 16),
            hex[4] ? Number.parseInt(hex[4], 16) / 255 : 1,
        ];
    }
    const rgb =
        /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(
            value,
        );
    if (rgb) {
        return [
            Number(rgb[1]),
            Number(rgb[2]),
            Number(rgb[3]),
            rgb[4] === undefined ? 1 : Number(rgb[4]),
        ];
    }
    return undefined;
}

/** A region of the canvas in device pixels, and its pixels (RGBA, not premultiplied). */
export interface RasterRegion {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly pixels: Uint8ClampedArray;
}

/**
 * Writes square points into a region: each point's centre in CSS pixels times the scale, a side
 * of `size` CSS pixels rounded to whole device pixels (at least one), clipped to the region,
 * blended over what is there ("source-over") at the colour's alpha times `opacity`.
 */
export function rasterSquares(
    region: RasterRegion,
    points: Float32Array,
    length: number,
    scaleX: number,
    scaleY: number,
    size: number,
    color: Rgba,
    opacity: number,
): void {
    const { pixels, width, height } = region;
    const side = Math.max(1, Math.round(size * scaleX));
    const sideY = Math.max(1, Math.round(size * scaleY));
    const halfX = side / 2;
    const halfY = sideY / 2;
    const [r, g, b] = color;
    const alpha = color[3] * opacity;
    if (alpha <= 0) return;
    const opaque = alpha >= 1;
    // little-endian RGBA as one 32-bit word (every browser's byte order)
    const words = opaque
        ? new Uint32Array(pixels.buffer, pixels.byteOffset, width * height)
        : undefined;
    const word = ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
    const offsetX = region.x + halfX - 0.5;
    const offsetY = region.y + halfY - 0.5;
    for (let i = 0; i < length; i++) {
        // the square's first device pixel: round(centre - half), as floor(x + 0.5)
        let x0 = Math.floor((points[i * 2] as number) * scaleX - offsetX);
        let y0 = Math.floor((points[i * 2 + 1] as number) * scaleY - offsetY);
        // a gap (NaN) fails every comparison below: skipped
        if (!(x0 > -side && y0 > -sideY && x0 < width && y0 < height)) {
            continue;
        }
        let x1 = x0 + side;
        let y1 = y0 + sideY;
        if (x0 < 0) x0 = 0;
        if (y0 < 0) y0 = 0;
        if (x1 > width) x1 = width;
        if (y1 > height) y1 = height;
        if (words) {
            for (let row = y0 * width; row < y1 * width; row += width) {
                for (let at = row + x0; at < row + x1; at++) words[at] = word;
            }
            continue;
        }
        for (let y = y0; y < y1; y++) {
            for (
                let at = y * width + x0, end = y * width + x1;
                at < end;
                at++
            ) {
                const p = at * 4;
                const below = (pixels[p + 3] as number) / 255;
                const out = alpha + below * (1 - alpha);
                const keep = (below * (1 - alpha)) / out;
                const add = alpha / out;
                pixels[p] = r * add + (pixels[p] as number) * keep;
                pixels[p + 1] = g * add + (pixels[p + 1] as number) * keep;
                pixels[p + 2] = b * add + (pixels[p + 2] as number) * keep;
                pixels[p + 3] = out * 255;
            }
        }
    }
}
