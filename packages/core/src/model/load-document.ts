import type {
    AxisDescriptor,
    ChartDocument,
    ChartState,
    SeriesDescriptor,
} from "./chart-types.ts";
import { ChartValidationError, validateChart } from "./validate-chart.ts";

/** Freezes a JSON value deeply (the model's state is never mutated). */
export function deepFreeze<T>(value: T): T {
    if (
        value !== null &&
        typeof value === "object" &&
        !Object.isFrozen(value)
    ) {
        for (const child of Object.values(value)) {
            deepFreeze(child);
        }
        Object.freeze(value);
    }
    return value;
}

/**
 * A chart document as the model's state: validated (a `ChartValidationError` when not valid),
 * copied, normalized (ids generated where missing, defaults filled) and frozen.
 */
export function loadDocument(
    json: unknown,
    createId: (kind: "axis" | "series") => string,
): ChartState {
    const issues = validateChart(json);
    if (issues.length > 0) {
        throw new ChartValidationError(issues);
    }
    const input = structuredClone(json) as ChartDocument;
    const axes: AxisDescriptor[] = input.axes.map((axis) => ({
        ...axis,
        id: axis.id ?? createId("axis"),
    }));
    const series: SeriesDescriptor[] = input.series.map((entry) => ({
        id: entry.id ?? createId("series"),
        kind: entry.kind,
        // a layout's series names no axes: empty ids (decision 41)
        xAxisId: entry.xAxisId ?? "",
        yAxisId: entry.yAxisId ?? "",
        hidden: entry.hidden ?? false,
    }));
    return deepFreeze({
        version: 1,
        axes,
        series,
        viewport: input.viewport ?? {},
        brush: input.brush ?? null,
        selection: input.selection ?? [],
        focusedPoint: input.focusedPoint ?? null,
        // the families' fields are present only when the document has them
        ...(input.exploded ? { exploded: input.exploded } : {}),
        ...(input.drill !== undefined ? { drill: input.drill } : {}),
        ...(input.pinned ? { pinned: input.pinned } : {}),
        ...(input.camera ? { camera: input.camera } : {}),
    });
}
