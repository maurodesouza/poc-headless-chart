import type { ChartView } from "@poc/chart";
import { useEngineValue } from "./internal.ts";

/** The view the engine computed (re-renders on every view change: a zoom frame, a resize). */
export function useChartView(): ChartView {
    return useEngineValue(["view"], (engine) => engine.get("view"));
}
