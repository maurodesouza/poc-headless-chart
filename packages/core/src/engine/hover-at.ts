// Hit-testing the view at a pixel: the hover target, whatever renders the marks. Lines and areas
// answer by x (binary search in the series' data at the pointer's value, then the series whose
// point is nearest the pointer vertically); scatter by a lazily built grid over its projected
// points; bars by containment.
import type { ChartData } from "../data/create-chart-data.ts";
import {
    createSpatialIndex,
    type SpatialIndex,
} from "../hit/create-spatial-index.ts";
import { nearestByX } from "../hit/nearest-by-x.ts";
import type {
    ChartView,
    Hover,
    HoverTarget,
    SeriesView,
} from "./engine-types.ts";

/** How near a scatter point must be, in pixels. */
const SCATTER_RADIUS = 24;

const indexes = new WeakMap<SeriesView, SpatialIndex>();

function indexOf(series: SeriesView): SpatialIndex {
    let index = indexes.get(series);
    if (!index) {
        index = createSpatialIndex([
            {
                seriesId: series.seriesId,
                points: series.points,
                length: series.length,
            },
        ]);
        indexes.set(series, index);
    }
    return index;
}

/** The hover at `(x, y)` (pixels of the measured element), or null outside the plot. */
export function hoverAt(
    view: ChartView,
    data: ChartData,
    x: number,
    y: number,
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
            const hit = indexOf(series).nearest(x, y, SCATTER_RADIUS);
            if (hit && hit.distance < bestDistance) {
                bestDistance = hit.distance;
                best = {
                    seriesId: series.seriesId,
                    index: hit.index,
                    x: stored.x[hit.index] as number,
                    y: stored.y[hit.index] as number,
                    px: series.points[hit.index * 2] as number,
                    py: series.points[hit.index * 2 + 1] as number,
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
