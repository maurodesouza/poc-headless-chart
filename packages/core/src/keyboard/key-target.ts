// Where a navigation key moves the keyboard focus: the next or previous point of the focused
// series in x order, the first or last point in view, a jump of a tenth of the points in view
// (PageUp / PageDown: stepping one by one through a million points is useless), or the nearest
// point by x in the next or previous visible series. Points with no value (gaps) are skipped.
import type { ChartData, StoredSeries } from "../data/create-chart-data.ts";
import type { PointRef, SeriesDescriptor } from "../model/chart-types.ts";
import type { Range } from "../scale/range.ts";
import type { KeyAction } from "./keymap.ts";
import { type SeriesOrder, seriesOrder } from "./series-order.ts";

/** What a target is computed from. */
export interface KeyTargetContext {
    readonly data: ChartData;
    /** the visible series, in the document's order */
    readonly series: readonly SeriesDescriptor[];
    /** the shown x domain of a series' x axis (undefined: a band axis, every point shown) */
    readonly domainOf: (series: SeriesDescriptor) => Range | undefined;
    /** the focused point, when it is on a visible series and inside its data */
    readonly focused: PointRef | null;
}

/** The navigation actions (the others act on the viewport or the selection). */
export type NavigationAction = Extract<
    KeyAction,
    | "next-point"
    | "previous-point"
    | "next-series"
    | "previous-series"
    | "first-point"
    | "last-point"
    | "page-forward"
    | "page-back"
>;

const hasValue = (stored: StoredSeries, index: number) =>
    !Number.isNaN(stored.y[index] as number);

/** The first rank from `rank` in steps of `delta` (±1) whose point has a value; -1 if none. */
function valued(
    stored: StoredSeries,
    order: SeriesOrder,
    rank: number,
    delta: 1 | -1,
): number {
    for (let at = rank; at >= 0 && at < order.length; at += delta) {
        if (hasValue(stored, order.indexAt(at))) return at;
    }
    return -1;
}

/** The ranks in view: `[first, last]`, inclusive; empty (`last < first`) when none. */
function ranksInView(
    order: SeriesOrder,
    domain: Range | undefined,
): readonly [number, number] {
    if (!domain) return [0, order.length - 1];
    const from = Math.min(domain[0], domain[1]);
    const to = Math.max(domain[0], domain[1]);
    const first = order.rankAtX(from);
    const last = order.rankAfterX(to) - 1;
    return [first, last];
}

/** The first point in view of a series (or of the whole series when none is in view). */
function firstPoint(
    context: KeyTargetContext,
    series: SeriesDescriptor,
    stored: StoredSeries,
    end: "first" | "last",
): PointRef | null {
    const order = seriesOrder(stored);
    if (order.length === 0) return null;
    const [first, last] = ranksInView(order, context.domainOf(series));
    const inView = last >= first;
    const rank =
        end === "first"
            ? valued(stored, order, inView ? first : 0, 1)
            : valued(stored, order, inView ? last : order.length - 1, -1);
    return rank < 0
        ? null
        : { seriesId: series.id, index: order.indexAt(rank) };
}

/** The point of a series nearest an x value (by x order), skipping gaps. */
function nearestTo(
    series: SeriesDescriptor,
    stored: StoredSeries,
    value: number,
): PointRef | null {
    const order = seriesOrder(stored);
    if (order.length === 0) return null;
    const after = Math.min(order.length - 1, order.rankAtX(value));
    const before = Math.max(0, after - 1);
    const xAt = (rank: number) => stored.x[order.indexAt(rank)] as number;
    const start =
        Math.abs(xAt(before) - value) <= Math.abs(xAt(after) - value)
            ? before
            : after;
    const right = valued(stored, order, start, 1);
    const left = valued(stored, order, start, -1);
    const rank =
        left < 0
            ? right
            : right < 0
              ? left
              : Math.abs(xAt(left) - value) <= Math.abs(xAt(right) - value)
                ? left
                : right;
    return rank < 0
        ? null
        : { seriesId: series.id, index: order.indexAt(rank) };
}

/**
 * The point a navigation key focuses, or null when it stays (an edge, no visible series). With no
 * focused point, End focuses the last point in view of the first visible series, and every other
 * navigation key its first point in view.
 */
export function keyTarget(
    action: NavigationAction,
    context: KeyTargetContext,
): PointRef | null {
    const { data, focused } = context;
    const visible = context.series.filter((entry) => data.get(entry.id));
    const first = visible[0];
    if (!first) return null;
    const current = focused
        ? visible.find((entry) => entry.id === focused.seriesId)
        : undefined;
    const stored = current ? data.get(current.id) : undefined;
    if (!focused || !current || !stored || focused.index >= stored.length) {
        return firstPoint(
            context,
            first,
            data.get(first.id) as StoredSeries,
            action === "last-point" ? "last" : "first",
        );
    }
    const order = seriesOrder(stored);
    const rank = order.rankOf(focused.index);
    const step = (delta: number): PointRef | null => {
        const target = Math.min(order.length - 1, Math.max(0, rank + delta));
        const found = valued(stored, order, target, delta >= 0 ? 1 : -1);
        if (found < 0 || found === rank) return null;
        return { seriesId: current.id, index: order.indexAt(found) };
    };
    switch (action) {
        case "next-point":
            return step(1);
        case "previous-point":
            return step(-1);
        case "first-point":
            return firstPoint(context, current, stored, "first");
        case "last-point":
            return firstPoint(context, current, stored, "last");
        case "page-forward":
        case "page-back": {
            const [from, to] = ranksInView(order, context.domainOf(current));
            const jump = Math.max(1, Math.round((to - from + 1) / 10));
            return step(action === "page-forward" ? jump : -jump);
        }
        case "next-series":
        case "previous-series": {
            const at = visible.indexOf(current);
            const next = visible[at + (action === "next-series" ? 1 : -1)];
            const nextStored = next ? data.get(next.id) : undefined;
            if (!next || !nextStored) return null;
            return nearestTo(
                next,
                nextStored,
                stored.x[focused.index] as number,
            );
        }
    }
}
