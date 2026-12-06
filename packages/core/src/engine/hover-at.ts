// Hit-testing the view at a pixel: the hover target, whatever renders the marks. Lines and areas
// answer by x (binary search in the series' data at the pointer's value, then the series whose
// point is nearest the pointer vertically); scatter by a grid over its data values, built once per
// stored series and queried through the scales, so a zoom never rebuilds it; bars by containment.
import type { ChartData, StoredSeries } from "../data/create-chart-data.ts";
import {
    createScatterIndex,
    type ScatterIndex,
} from "../hit/create-scatter-index.ts";
import { nearestByX } from "../hit/nearest-by-x.ts";
import type { ChartView, Hover, HoverTarget } from "./engine-types.ts";

/** How near a scatter point must be, in pixels. */
const SCATTER_RADIUS = 24;

/**
 * From this many scatter points in the view (all series together) the scatter indexes are not
 * built on the first hover: the engine builds them in the page's idle time after the first frame,
 * and the hover answers "not ready" (no target) until every visible one is built (Epic E, decision
 * 57). Fewer build on the first query, in well under a frame.
 */
export const DEFERRED_INDEX_LENGTH = 500_000;

/** By stored series (a new object on every `data.set`). */
const indexes = new WeakMap<StoredSeries, ScatterIndex>();

/** A stored series' scatter index (made, not built: it builds on a query or by `prepare`). */
export function scatterIndexOf(stored: StoredSeries): ScatterIndex {
    let index = indexes.get(stored);
    if (!index) {
        index = createScatterIndex(stored.x, stored.y, stored.length);
        indexes.set(stored, index);
    }
    return index;
}

/** The visible scatter series' indexes that are deferred and not built yet. */
export function pendingIndexes(
    view: ChartView,
    data: ChartData,
): ScatterIndex[] {
    // the view's scatter points together: their indexes are built one after the other
    const stored: StoredSeries[] = [];
    let total = 0;
    for (const series of view.series) {
        if (series.kind !== "scatter") continue;
        const entry = data.get(series.seriesId);
        if (!entry) continue;
        stored.push(entry);
        total += entry.length;
    }
    if (total < DEFERRED_INDEX_LENGTH) return [];
    const pending: ScatterIndex[] = [];
    for (const entry of stored) {
        const index = scatterIndexOf(entry);
        if (!index.built) pending.push(index);
    }
    return pending;
}

/**
 * The hover at `(x, y)` (pixels of the measured element), or null outside the plot. While a
 * deferred index is not built (`ready` false) the hover has no target: never a wrong point.
 */
export function hoverAt(
    view: ChartView,
    data: ChartData,
    x: number,
    y: number,
    ready = true,
): Hover | null {
    const { plot } = view;
    if (
        x < plot.x ||
        x > plot.x + plot.width ||
        y < plot.y ||
        y > plot.y + plot.height
    ) {
        return null;
    }
    if (!ready) return { x, y, target: null };
    let best: HoverTarget | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const series of view.series) {
        const xAxis = view.axisBy[series.xAxisId];
        const yAxis = view.axisBy[series.yAxisId];
        const stored = data.get(series.seriesId);
        if (!xAxis || !yAxis || !stored) continue;
        if (series.kind === "bar") {
            for (const rect of series.bars) {
                if (
                    x >= rect.x &&
                    x <= rect.x + rect.width &&
                    y >= rect.y &&
                    y <= rect.y + rect.height
                ) {
                    return {
                        x,
                        y,
                        target: {
                            seriesId: series.seriesId,
                            index: rect.index,
                            x: rect.index,
                            y: rect.value,
                            px: rect.x + rect.width / 2,
                            py: rect.y,
                        },
                    };
                }
            }
            continue;
        }
        if (xAxis.scale.kind === "band" || yAxis.scale.kind === "band")
            continue;
        if (series.kind === "scatter") {
            const hit = scatterIndexOf(stored).nearest(
                xAxis.scale,
                yAxis.scale,
                x,
                y,
                SCATTER_RADIUS,
            );
            if (hit && hit.distance < bestDistance) {
                const valueX = stored.x[hit.index] as number;
                const valueY = stored.y[hit.index] as number;
                bestDistance = hit.distance;
                best = {
                    seriesId: series.seriesId,
                    index: hit.index,
                    x: valueX,
                    y: valueY,
                    px: xAxis.scale.map(valueX),
                    py: yAxis.scale.map(valueY),
                };
            }
            continue;
        }
        const index = nearestByX(stored.x, xAxis.scale.invert(x), stored.y);
        if (index < 0) continue;
        const valueX = stored.x[index] as number;
        const valueY = stored.y[index] as number;
        const px = xAxis.scale.map(valueX);
        const py = yAxis.scale.map(valueY);
        const distance = Math.abs(py - y);
        if (distance < bestDistance) {
            bestDistance = distance;
            best = {
                seriesId: series.seriesId,
                index,
                x: valueX,
                y: valueY,
                px,
                py,
            };
        }
    }
    return { x, y, target: best };
}
