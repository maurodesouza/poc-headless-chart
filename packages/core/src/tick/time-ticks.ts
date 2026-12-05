// Time ticks across zoom levels, from milliseconds to years, calendar-aligned on the wall clock of
// a zone: hours on multiples of the step within the day, days at midnight (or when the day starts,
// on a DST day whose midnight is skipped), months on their first day, years on January 1. No date
// library: wall clocks go through `Intl` (src/time-zone/). Values only; formatting is the app's.
import { fromEpochDay, toEpochDay } from "../time-zone/epoch-day.ts";
import {
    instantToLocal,
    localToInstant,
} from "../time-zone/local-to-instant.ts";
import { resolveTimeZone } from "../time-zone/resolve-time-zone.ts";
import { linearTickStep } from "./linear-ticks.ts";

export type TimeUnit =
    | "millisecond"
    | "second"
    | "minute"
    | "hour"
    | "day"
    | "month"
    | "year";

/** The calendar step between ticks: `{ unit: "hour", step: 6 }` is every six hours. */
export interface TimeInterval {
    readonly unit: TimeUnit;
    readonly step: number;
}

export interface TimeTicks {
    /** instants (epoch ms), ascending, inside the domain */
    readonly values: number[];
    /** the interval they follow: the app picks its format from it */
    readonly interval: TimeInterval;
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MONTH = 30 * DAY;
const YEAR = 365 * DAY;

const UNIT_MS: Record<TimeUnit, number> = {
    millisecond: 1,
    second: SECOND,
    minute: MINUTE,
    hour: HOUR,
    day: DAY,
    month: MONTH,
    year: YEAR,
};

/** The intervals below a year, each step dividing its parent unit, finest first. */
const INTERVALS: readonly TimeInterval[] = [
    ...[1, 2, 5, 10, 20, 50, 100, 200, 500].map((step) => ({
        unit: "millisecond" as const,
        step,
    })),
    ...[1, 2, 5, 10, 15, 30].map((step) => ({ unit: "second" as const, step })),
    ...[1, 2, 5, 10, 15, 30].map((step) => ({ unit: "minute" as const, step })),
    ...[1, 2, 3, 6, 12].map((step) => ({ unit: "hour" as const, step })),
    ...[1, 2].map((step) => ({ unit: "day" as const, step })),
    ...[1, 2, 3, 6].map((step) => ({ unit: "month" as const, step })),
];

/** Never more than this many candidates per call, whatever the input. */
const MAX_CANDIDATES = 10_000;

/** The interval for about `count` ticks over `span` milliseconds. */
export function timeTickInterval(span: number, count: number): TimeInterval {
    const target = span / Math.max(1, count);
    if (target >= YEAR * 0.75) {
        const step = Math.max(1, linearTickStep(0, span / YEAR, count));
        return { unit: "year", step: Math.round(step) };
    }
    let best = INTERVALS[0] as TimeInterval;
    let bestError = Number.POSITIVE_INFINITY;
    for (const interval of INTERVALS) {
        const error = Math.abs(
            Math.log((UNIT_MS[interval.unit] * interval.step) / target),
        );
        if (error < bestError) {
            best = interval;
            bestError = error;
        }
    }
    return best;
}

/** The local-epoch candidates (wall clocks counted as UTC) of an interval over a local range. */
function localCandidates(
    interval: TimeInterval,
    localStart: number,
    localEnd: number,
): number[] {
    const { unit, step } = interval;
    const candidates: number[] = [];
    if (unit === "month" || unit === "year") {
        const first = fromEpochDay(Math.floor(localStart / DAY));
        let year = first.year;
        let month = unit === "year" ? 1 : first.month;
        if (unit === "year") {
            year = Math.floor(year / step) * step;
        } else {
            month = Math.floor((month - 1) / step) * step + 1;
        }
        while (candidates.length < MAX_CANDIDATES) {
            const local = toEpochDay({ year, month, day: 1 }) * DAY;
            if (local > localEnd) {
                break;
            }
            candidates.push(local);
            if (unit === "year") {
                year += step;
            } else {
                month += step;
                if (month > 12) {
                    month -= 12;
                    year += 1;
                }
            }
        }
        return candidates;
    }
    if (unit === "day") {
        let epochDay = Math.floor(localStart / DAY);
        while (candidates.length < MAX_CANDIDATES) {
            const local = epochDay * DAY;
            if (local > localEnd) {
                break;
            }
            // every `step` days of the month: 1, 3, 5, ... (a month boundary resets the count)
            if ((fromEpochDay(epochDay).day - 1) % step === 0) {
                candidates.push(local);
            }
            epochDay += 1;
        }
        return candidates;
    }
    // sub-day units: multiples of the step on the wall clock (the step divides its parent unit,
    // so the multiples of the local epoch are aligned within the day)
    const size = UNIT_MS[unit] * step;
    for (
        let local = Math.floor(localStart / size) * size;
        local <= localEnd && candidates.length < MAX_CANDIDATES;
        local += size
    ) {
        candidates.push(local);
    }
    return candidates;
}

/**
 * About `count` calendar-aligned ticks between the instants `start` and `end`, on the wall clock
 * of `timeZone` (`"UTC"`, an IANA name, or `"local"` for the host's zone). A wall clock a DST
 * change skips lands past the gap and a repeated one at its first instant, so ticks stay unique
 * and ascending.
 */
export function timeTicks(
    start: number,
    end: number,
    count: number,
    timeZone = "UTC",
): TimeTicks {
    const low = Math.min(start, end);
    const high = Math.max(start, end);
    const interval = timeTickInterval(high - low, count);
    if (!Number.isFinite(low) || !Number.isFinite(high)) {
        return { values: [], interval };
    }
    const zone = resolveTimeZone(timeZone);
    const values: number[] = [];
    for (const local of localCandidates(
        interval,
        instantToLocal(low, zone),
        instantToLocal(high, zone) + DAY,
    )) {
        const instant = localToInstant(local, zone);
        if (instant < low || instant > high) {
            continue;
        }
        if (values.length === 0 || instant > (values.at(-1) as number)) {
            values.push(instant);
        }
    }
    return { values, interval };
}

/** The first tick boundary at or before `at`, and the first at or after it, for `interval`. */
export function timeIntervalBounds(
    at: number,
    interval: TimeInterval,
    timeZone = "UTC",
): readonly [number, number] {
    const zone = resolveTimeZone(timeZone);
    const local = instantToLocal(at, zone);
    const span = UNIT_MS[interval.unit] * interval.step;
    const candidates = localCandidates(
        interval,
        local - span * 2,
        local + span * 2,
    ).map((candidate) => localToInstant(candidate, zone));
    let floor = at;
    let ceil = at;
    for (const candidate of candidates) {
        if (candidate <= at) {
            floor = candidate;
        }
    }
    for (const candidate of candidates) {
        if (candidate >= at) {
            ceil = candidate;
            break;
        }
    }
    return [floor, ceil];
}
