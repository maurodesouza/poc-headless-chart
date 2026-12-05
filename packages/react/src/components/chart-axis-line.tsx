import * as React from "react";
import type { ChartAxisState } from "../hooks/use-chart-axis.ts";
import {
    dataAttributes,
    type SvgPartProps,
    useRenderElement,
} from "../utils/use-render.ts";
import { AxisContext } from "./chart-axis.tsx";

export type ChartAxisLineProps = SvgPartProps<
    ChartAxisState,
    SVGLineElement,
    "x1" | "x2" | "y1" | "y2"
>;

/** `Chart.AxisLine`: the axis' `line` along the plot's edge. */
export function ChartAxisLine(props: ChartAxisLineProps): React.ReactElement {
    const axis = React.useContext(AxisContext);
    if (!axis) throw new Error("Chart.AxisLine must be inside <Chart.Axis>");
    const { plot, edgePosition: at } = axis;
    const line =
        axis.dimension === "x"
            ? { x1: plot.x, x2: plot.x + plot.width, y1: at, y2: at }
            : { x1: at, x2: at, y1: plot.y, y2: plot.y + plot.height };
    return useRenderElement("line", props, {
        state: axis,
        props: {
            ...dataAttributes({
                "chart-part": "axis-line",
                dimension: axis.dimension,
            }),
            ...line,
        },
    });
}
