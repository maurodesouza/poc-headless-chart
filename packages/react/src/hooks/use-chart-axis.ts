import type {
    AxisView,
    Direction,
    PlotRect,
    Tick,
    TimeInterval,
} from "@poc/chart";
import { dataAttributes } from "../utils/use-render.ts";
import { useEngineValue } from "./internal.ts";

/** The plot edge an axis is drawn on: logical for y (`start`, `end`), physical for x. */
export type AxisEdge = "top" | "bottom" | "start" | "end";

/** An axis part's state. */
export interface ChartAxisState {
    readonly axisId: string;
    readonly dimension: "x" | "y";
    readonly ticks: readonly Tick[];
    readonly zoomed: boolean;
    /** the plot area, so the app can place the axis on its edge */
    readonly plot: PlotRect;
    readonly edge: AxisEdge;
    readonly direction: Direction;
    /** the edge's pixel: a y for `top`/`bottom`, an x for `start`/`end` */
    readonly edgePosition: number;
    /** a time axis' tick interval, to pick a format */
    readonly interval: TimeInterval | undefined;
    /** the axis as the engine drew it */
    readonly axis: AxisView | undefined;
}

function edgePositionOf(
    plot: PlotRect,
    edge: AxisEdge,
    direction: Direction,
): number {
    switch (edge) {
        case "top":
            return plot.y;
        case "bottom":
            return plot.y + plot.height;
        case "start":
            return direction === "rtl" ? plot.x + plot.width : plot.x;
        case "end":
            return direction === "rtl" ? plot.x : plot.x + plot.width;
    }
}

/**
 * An axis' state and props; re-renders only when the axis or the plot changes. `edge` defaults to
 * `bottom` for an x axis and `start` for a y axis.
 */
export function useChartAxis(
    axisId: string,
    edge?: AxisEdge,
): {
    state: ChartAxisState;
    props: Record<string, string>;
} {
    const axis = useEngineValue(
        ["view"],
        (engine) => engine.get("view").axisBy[axisId],
    );
    const plot = useEngineValue(["view"], (engine) => engine.get("view").plot);
    const direction = useEngineValue(
        ["view"],
        (engine) => engine.get("view").direction,
    );
    const dimension = axis?.dimension ?? "x";
    const resolvedEdge = edge ?? (dimension === "x" ? "bottom" : "start");
    return {
        state: {
            axisId,
            dimension,
            ticks: axis?.ticks ?? [],
            zoomed: axis?.zoomed ?? false,
            plot,
            edge: resolvedEdge,
            direction,
            edgePosition: edgePositionOf(plot, resolvedEdge, direction),
            interval: axis?.interval,
            axis,
        },
        props: dataAttributes({
            "axis-id": axisId,
            dimension,
            edge: resolvedEdge,
            zoomed: axis?.zoomed,
        }),
    };
}
