import type { LayoutView } from "@poc/chart";
import { useEngineValue } from "./internal.ts";

/**
 * The marks, guides and frame of the chart's layout (polar, hierarchy, ...), or undefined for a
 * cartesian chart. For the app's own elements: a donut's centre slot, a label per guide.
 */
export function useChartLayout(): LayoutView | undefined {
    return useEngineValue(["view"], (engine) => engine.get("view").layout);
}
