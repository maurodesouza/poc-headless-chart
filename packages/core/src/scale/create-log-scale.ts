// A logarithmic scale: equal ratios at equal distances. Its domain must be strictly positive
// (or strictly negative: the scale mirrors); a value of the wrong sign, or zero, maps to NaN.
// Ticks are the powers of the base, with 2 and 5 times them when the domain spans few decades.
// Written from the behaviour of d3-scale's log scale (read only, nothing copied).
import type { Range } from "./range.ts";

export interface LogScale {
    readonly kind: "log";
    readonly domain: Range;
    readonly range: Range;
    readonly base: number;
    map(value: number): number;
    invert(pixel: number): number;
    /** the domain widened to whole powers of the base */
    nice(): LogScale;
    /** tick values inside the domain, ascending */
    ticks(count?: number): number[];
}

export interface LogScaleOptions {
    readonly domain: Range;
    readonly range: Range;
    /** default 10 */
    readonly base?: number;
}

export function createLogScale(options: LogScaleOptions): LogScale {
    const { domain, range } = options;
    const base = options.base ?? 10;
    const sign = domain[0] < 0 && domain[1] < 0 ? -1 : 1;
    const log = (value: number) => Math.log(sign * value) / Math.log(base);
    const l0 = log(domain[0]);
    const l1 = log(domain[1]);
    const span = l1 - l0;
    const map = (value: number): number => {
        if (!(sign * value > 0)) return Number.NaN;
        if (span === 0) return (range[0] + range[1]) / 2;
        return range[0] + ((log(value) - l0) / span) * (range[1] - range[0]);
    };
    const invert = (pixel: number): number => {
        const t =
            range[1] === range[0]
                ? 0
                : (pixel - range[0]) / (range[1] - range[0]);
        return sign * base ** (l0 + t * span);
    };
    const scale: LogScale = {
        kind: "log",
        domain,
        range,
        base,
        map,
        invert,
        nice: () => {
            const low = Math.min(l0, l1);
            const high = Math.max(l0, l1);
            const lo = sign * base ** Math.floor(low);
            const hi = sign * base ** Math.ceil(high);
            const ascending = l0 <= l1;
            return createLogScale({
                domain: ascending === sign > 0 ? [lo, hi] : [hi, lo],
                range,
                base,
            });
        },
        ticks: (count = 10) => {
            const low = Math.min(l0, l1);
            const high = Math.max(l0, l1);
            if (!Number.isFinite(low) || !Number.isFinite(high)) return [];
            const lo = Math.min(sign * domain[0], sign * domain[1]);
            const hi = Math.max(sign * domain[0], sign * domain[1]);
            const decades = Math.ceil(high) - Math.floor(low);
            const multiples =
                decades < count / 2 ? (base === 10 ? [1, 2, 5] : [1]) : [1];
            const stride = Math.max(1, Math.ceil(decades / count));
            const out: number[] = [];
            for (
                let power = Math.floor(low);
                power <= Math.ceil(high);
                power += stride
            ) {
                for (const multiple of multiples) {
                    const value = multiple * base ** power;
                    if (value >= lo * (1 - 1e-12) && value <= hi * (1 + 1e-12))
                        out.push(value);
                }
            }
            return sign > 0 ? out : out.map((value) => -value).reverse();
        },
    };
    return Object.freeze(scale);
}
