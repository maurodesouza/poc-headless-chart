import { linearTickStep } from "../tick/linear-ticks.ts";
import type { Range } from "./range.ts";

/** A linear map from a domain (data units) to a range (pixels). A plain object: cheap to create. */
export interface LinearScale {
    readonly kind: "linear";
    readonly domain: Range;
    readonly range: Range;
    /** values outside the domain map to the range's ends */
    readonly clamp: boolean;
    /** the pixel of a value */
    map(value: number): number;
    /** the value of a pixel */
    invert(pixel: number): number;
    /** the same scale over the domain widened to tick steps (for about `count` ticks) */
    nice(count?: number): LinearScale;
}

export interface LinearScaleOptions {
    readonly domain: Range;
    readonly range: Range;
    readonly clamp?: boolean;
}

/** Widens a domain outward to multiples of its tick step (kept when degenerate). */
export function niceLinearDomain(domain: Range, count: number): Range {
    const [d0, d1] = domain;
    const reversed = d1 < d0;
    let low = reversed ? d1 : d0;
    let high = reversed ? d0 : d1;
    // twice: widening can change the step (d3-scale's behaviour, rewritten)
    for (let pass = 0; pass < 2; pass++) {
        const step = linearTickStep(low, high, count);
        if (step === 0) {
            break;
        }
        low = Math.floor(low / step) * step;
        high = Math.ceil(high / step) * step;
    }
    return reversed ? [high, low] : [low, high];
}

/** A linear scale. A zero-width domain maps every value to the middle of the range. */
export function createLinearScale(options: LinearScaleOptions): LinearScale {
    const { domain, range } = options;
    const clamp = options.clamp ?? false;
    const [d0, d1] = domain;
    const [r0, r1] = range;
    const span = d1 - d0;
    const k = span === 0 ? 0 : (r1 - r0) / span;
    const middle = (r0 + r1) / 2;
    const low = Math.min(d0, d1);
    const high = Math.max(d0, d1);
    return {
        kind: "linear",
        domain,
        range,
        clamp,
        map:
            span === 0
                ? () => middle
                : clamp
                  ? (value) =>
                        r0 + (Math.min(high, Math.max(low, value)) - d0) * k
                  : (value) => r0 + (value - d0) * k,
        invert: (pixel) =>
            r1 === r0
                ? d0
                : d0 +
                  ((clamp
                      ? Math.min(
                            Math.max(r0, r1),
                            Math.max(Math.min(r0, r1), pixel),
                        )
                      : pixel) -
                      r0) *
                      (span / (r1 - r0)),
        nice: (count = 10) =>
            createLinearScale({
                domain: niceLinearDomain(domain, count),
                range,
                clamp,
            }),
    };
}
