import { type ChartContextValue, useChartContext } from "./internal.ts";

/** The chart's model, engine and data, from inside `Chart.Root`. */
export function useChart(): ChartContextValue {
    return useChartContext();
}
