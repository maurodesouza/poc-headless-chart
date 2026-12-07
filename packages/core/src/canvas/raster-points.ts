import type { DensityGrid } from "../density/density-grid.ts";

// Token mode's fast path for scatter points: square points written straight into a pixel buffer
// of the plot (one `putImageData` per paint), instead of one path rectangle per point. 300 k
// points as path rectangles cost the 2D context ~19 ms a paint on the maintainer's machine, more
// than a frame; written as pixels they cost a few milliseconds (docs/reports/canvas.md). Squares
// are snapped to whole device pixels: the alignment rule's snapping, done in the painter.

/** An RGBA colour, each channel 0–255, alpha 0–1. */
import type { Rgba } from "../marks/mark-style.ts";

export type { Rgba } from "../marks/mark-style.ts";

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

/** A round point's coverage: `side` × `side` device pixels, each 0–1 (the share of it inside). */
export interface PointMask {
    readonly side: number;
    readonly coverage: Float32Array;
}

const masks = new Map<number, PointMask>();

/**
 * The coverage mask of a circle `diameter` device pixels wide (at least one), sampled 4 × 4 per
 * pixel: the stamp round points are written with instead of one `arc` path each. Kept per size.
 */
export function circleMask(diameter: number): PointMask {
    const side = Math.max(1, Math.round(diameter));
    let mask = masks.get(side);
    if (mask) return mask;
    const coverage = new Float32Array(side * side);
    const radius = side / 2;
    const samples = 4;
    for (let y = 0; y < side; y++) {
        for (let x = 0; x < side; x++) {
            let inside = 0;
            for (let sy = 0; sy < samples; sy++) {
                for (let sx = 0; sx < samples; sx++) {
                    const dx = x + (sx + 0.5) / samples - radius;
                    const dy = y + (sy + 0.5) / samples - radius;
                    if (dx * dx + dy * dy <= radius * radius) inside++;
                }
            }
            coverage[y * side + x] = inside / (samples * samples);
        }
    }
    mask = { side, coverage };
    masks.set(side, mask);
    return mask;
}

/**
 * Writes round points into a region: the mask stamped around each point's centre (CSS pixels times
 * the scale, snapped to whole device pixels as squares are), blended over what is there at the
 * colour's alpha times `opacity` times each pixel's coverage. A fully covered pixel of an opaque
 * colour is written as one word.
 */
export function rasterMask(
    region: RasterRegion,
    points: Float32Array,
    length: number,
    scaleX: number,
    scaleY: number,
    mask: PointMask,
    color: Rgba,
    opacity: number,
): void {
    const { pixels, width, height } = region;
    const { side, coverage } = mask;
    const half = side / 2;
    const [r, g, b] = color;
    const alpha = color[3] * opacity;
    if (alpha <= 0) return;
    const words = new Uint32Array(
        pixels.buffer,
        pixels.byteOffset,
        width * height,
    );
    const word = ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
    const offsetX = region.x + half - 0.5;
    const offsetY = region.y + half - 0.5;
    for (let i = 0; i < length; i++) {
        const x0 = Math.floor((points[i * 2] as number) * scaleX - offsetX);
        const y0 = Math.floor((points[i * 2 + 1] as number) * scaleY - offsetY);
        if (!(x0 > -side && y0 > -side && x0 < width && y0 < height)) continue;
        for (let my = 0; my < side; my++) {
            const y = y0 + my;
            if (y < 0 || y >= height) continue;
            for (let mx = 0; mx < side; mx++) {
                const x = x0 + mx;
                if (x < 0 || x >= width) continue;
                const cover = (coverage[my * side + mx] as number) * alpha;
                if (cover <= 0) continue;
                const at = y * width + x;
                if (cover >= 1) {
                    words[at] = word;
                    continue;
                }
                const p = at * 4;
                const below = (pixels[p + 3] as number) / 255;
                const out = cover + below * (1 - cover);
                const keep = (below * (1 - cover)) / out;
                const add = cover / out;
                pixels[p] = r * add + (pixels[p] as number) * keep;
                pixels[p + 1] = g * add + (pixels[p + 1] as number) * keep;
                pixels[p + 2] = b * add + (pixels[p + 2] as number) * keep;
                pixels[p + 3] = out * 255;
            }
        }
    }
}

/** The per-pixel series levels `rasterDensity` stamps into, kept between paints of one size. */
let levels: Uint8Array | undefined;

/**
 * Paints a density grid (level of detail) into a region: each occupied cell's square in the
 * colour of its last series, every colour opaque, over a cleared region. Each pixel takes the
 * last series covering it, as stamping the points one by one would.
 */
export function rasterDensity(
    region: RasterRegion,
    grid: DensityGrid,
    colors: readonly Rgba[],
): void {
    const { pixels, width, height } = region;
    const { side, sideY, top } = grid;
    const size = width * height;
    if (!levels || levels.length !== size) levels = new Uint8Array(size);
    else levels.fill(0);
    const level = levels;
    for (let cy = 0; cy < grid.height; cy++) {
        const row = cy * grid.width;
        const y0 = Math.max(0, cy - (sideY - 1));
        const y1 = Math.min(height, cy + 1);
        if (y0 >= y1) continue;
        for (let cx = 0; cx < grid.width; cx++) {
            const value = top[row + cx] as number;
            if (value === 0) continue;
            const x0 = Math.max(0, cx - (side - 1));
            const x1 = Math.min(width, cx + 1);
            for (let y = y0; y < y1; y++) {
                for (
                    let at = y * width + x0, end = y * width + x1;
                    at < end;
                    at++
                ) {
                    if ((level[at] as number) < value) level[at] = value;
                }
            }
        }
    }
    const words = new Uint32Array(pixels.buffer, pixels.byteOffset, size);
    const table = new Uint32Array(colors.length + 1);
    colors.forEach(([r, g, b], index) => {
        table[index + 1] = ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
    });
    for (let at = 0; at < size; at++) {
        const value = level[at] as number;
        if (value !== 0) words[at] = table[value] as number;
    }
}
