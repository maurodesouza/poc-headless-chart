import { timeIntervalBounds, timeTickInterval } from "../tick/time-ticks.ts";
import { resolveTimeZone } from "../time-zone/resolve-time-zone.ts";
import { createLinearScale } from "./create-linear-scale.ts";
import type { Range } from "./range.ts";

/**
 * A time scale: linear over instants (epoch ms), with the zone whose wall clock its ticks follow
 * (`"UTC"`, an IANA name, or `"local"`, the host's zone through `Intl`).
 */
export interface TimeScale {
    readonly kind: "time";
    readonly domain: Range;
    readonly range: Range;
    readonly clamp: boolean;
    /** the zone the ticks follow, as given */
    readonly timeZone: string;
    map(value: number): number;
    invert(pixel: number): number;
    /** the same scale over the domain widened to the tick interval (for about `count` ticks) */
    nice(count?: number): TimeScale;
}

export interface TimeScaleOptions {
    readonly domain: Range;
    readonly range: Range;
    readonly clamp?: boolean;
    /** default `"UTC"` */
    readonly timeZone?: string;
}

/** A time scale over instants. */
export function createTimeScale(options: TimeScaleOptions): TimeScale {
    const timeZone = options.timeZone ?? "UTC";
    const linear = createLinearScale(options);
    return {
        kind: "time",
        domain: options.domain,
        range: options.range,
        clamp: linear.clamp,
        timeZone,
        map: linear.map,
        invert: linear.invert,
        nice: (count = 10) => {
            const [d0, d1] = options.domain;
            const low = Math.min(d0, d1);
            const high = Math.max(d0, d1);
            const interval = timeTickInterval(high - low, count);
            const zone = resolveTimeZone(timeZone);
            const niceLow = timeIntervalBounds(low, interval, zone)[0];
            const niceHigh = timeIntervalBounds(high, interval, zone)[1];
            return createTimeScale({
                ...options,
                domain: d1 < d0 ? [niceHigh, niceLow] : [niceLow, niceHigh],
            });
        },
    };
}
