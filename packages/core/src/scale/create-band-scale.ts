import type { Range } from "./range.ts";

/** Categories laid out as equal bands along a range (bars). */
export interface BandScale {
    readonly kind: "band";
    readonly domain: readonly string[];
    readonly range: Range;
    /** distance from one band's start to the next one's */
    readonly step: number;
    /** a band's width: the step less the inner padding */
    readonly bandwidth: number;
    /** the start pixel of a category's band (the lower coordinate), `NaN` when unknown */
    map(category: string): number;
    /** the start pixel of the band at `index` (the lower coordinate) */
    position(index: number): number;
    /** the index of the band under a pixel, or -1 (in the padding or outside) */
    indexAt(pixel: number): number;
}

export interface BandScaleOptions {
    readonly domain: readonly string[];
    readonly range: Range;
    /** the share of a step between bands, 0–1 (default 0) */
    readonly paddingInner?: number;
    /** the space before the first and after the last band, in steps (default 0) */
    readonly paddingOuter?: number;
    /** where the bands sit when they do not fill the range: 0 start, 0.5 middle (default), 1 end */
    readonly align?: number;
}

/**
 * A band scale. A reversed range (`[width, 0]`, right to left) lays the first category at the
 * range's start, so the bands mirror; positions are always a band's lower coordinate.
 */
export function createBandScale(options: BandScaleOptions): BandScale {
    const { domain, range } = options;
    const paddingInner = Math.min(1, Math.max(0, options.paddingInner ?? 0));
    const paddingOuter = Math.max(0, options.paddingOuter ?? 0);
    const align = Math.min(1, Math.max(0, options.align ?? 0.5));
    const count = domain.length;
    const reversed = range[1] < range[0];
    const low = Math.min(range[0], range[1]);
    const high = Math.max(range[0], range[1]);
    const step =
        (high - low) / Math.max(1, count - paddingInner + paddingOuter * 2);
    const bandwidth = step * (1 - paddingInner);
    const start = low + (high - low - step * (count - paddingInner)) * align;
    const indexes = new Map(domain.map((category, index) => [category, index]));

    const position = (index: number): number =>
        start + (reversed ? count - 1 - index : index) * step;

    return {
        kind: "band",
        domain,
        range,
        step,
        bandwidth,
        position,
        map: (category) => {
            const index = indexes.get(category);
            return index === undefined ? Number.NaN : position(index);
        },
        indexAt: (pixel) => {
            if (step <= 0) {
                return -1;
            }
            const slot = Math.floor((pixel - start) / step);
            if (
                slot < 0 ||
                slot >= count ||
                pixel - start - slot * step > bandwidth
            ) {
                return -1;
            }
            return reversed ? count - 1 - slot : slot;
        },
    };
}
