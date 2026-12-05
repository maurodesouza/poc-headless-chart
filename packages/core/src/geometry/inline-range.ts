import type { Range } from "../scale/range.ts";

/** The page's reading direction. */
export type Direction = "ltr" | "rtl";

/**
 * The pixel range of the inline axis between `start` and `end` (physical, left to right):
 * reversed in a right-to-left page, so time and categories follow the reading order (Fragiola
 * `decisions.md#logical-links`). The block axis never flips.
 */
export function inlineRange(
    start: number,
    end: number,
    direction: Direction,
): Range {
    return direction === "rtl" ? [end, start] : [start, end];
}
