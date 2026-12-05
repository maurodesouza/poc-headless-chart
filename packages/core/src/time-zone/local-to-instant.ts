// Adapted from Calendar (fragiola/calendar, packages/core/src/time-zone/wall-clock-candidates.ts
// and wall-clock-to-instant.ts), same author and licence.
//
// A wall clock (as "local epoch" milliseconds: its fields counted as if UTC) → the instant the
// zone shows it at, with Temporal's `"compatible"` disambiguation: a repeated wall clock (an
// overlap, clocks set back) takes the earlier instant; a skipped one (a gap, clocks set forward)
// is read with the offset before the gap, so it lands as far past the gap as it was into it (New
// York's 02:30 on 2026-03-08 is 03:30 EDT). The candidate offsets are the zone's a day before and
// a day after: a day is wider than any offset, so both sides of a nearby transition are seen.
import { offsetMilliseconds } from "./offset-milliseconds.ts";

const MS_PER_DAY = 86_400_000;

/** The instant at which `timeZone` shows the wall clock `local` (`"compatible"`). */
export function localToInstant(local: number, timeZone: string): number {
    if (timeZone === "UTC") {
        return local;
    }
    const before = offsetMilliseconds(timeZone, local - MS_PER_DAY);
    const after = offsetMilliseconds(timeZone, local + MS_PER_DAY);
    let earliest = Number.POSITIVE_INFINITY;
    for (const offset of before === after ? [before] : [before, after]) {
        const instant = local - offset;
        if (offsetMilliseconds(timeZone, instant) === offset) {
            earliest = Math.min(earliest, instant);
        }
    }
    return Number.isFinite(earliest) ? earliest : local - before;
}

/** The wall clock (local epoch ms) `timeZone` shows at the instant `at`. */
export function instantToLocal(at: number, timeZone: string): number {
    return at + offsetMilliseconds(timeZone, at);
}
