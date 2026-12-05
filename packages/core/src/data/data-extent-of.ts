import type { ChartState } from "../model/chart-types.ts";
import type { Range } from "../scale/range.ts";
import type { ChartData } from "./create-chart-data.ts";

/**
 * The model's `extentOf` option over a data store: an axis' extent is the union of the extents
 * of the series drawn on it (hidden ones included, so hiding a series does not move the axis).
 */
export function dataExtentOf(
    data: ChartData,
): (axisId: string, state: ChartState) => Range | undefined {
    return (axisId, state) => {
        const axis = state.axes.find((entry) => entry.id === axisId);
        if (!axis) return undefined;
        let low = Number.POSITIVE_INFINITY;
        let high = Number.NEGATIVE_INFINITY;
        for (const series of state.series) {
            if (
                (axis.dimension === "x" ? series.xAxisId : series.yAxisId) !==
                axisId
            )
                continue;
            const extent = data.get(series.id)?.extent?.[axis.dimension];
            if (!extent) continue;
            if (extent[0] < low) low = extent[0];
            if (extent[1] > high) high = extent[1];
        }
        return low <= high ? [low, high] : undefined;
    };
}
