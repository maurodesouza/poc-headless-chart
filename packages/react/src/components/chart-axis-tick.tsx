import type { Tick } from "@poc/chart";
import * as React from "react";
import type { ChartAxisState } from "../hooks/use-chart-axis.ts";
import {
    dataAttributes,
    type SvgPartProps,
    useRenderElement,
} from "../utils/use-render.ts";
import { AxisContext } from "./chart-axis.tsx";

/** A tick's state. */
export interface ChartAxisTickState {
    readonly tick: Tick;
    readonly axis: ChartAxisState;
}

export type ChartAxisTickProps = SvgPartProps<
    ChartAxisTickState,
    SVGGElement,
    "transform"
> & {
    tick: Tick;
    children?: React.ReactNode;
};

/**
 * `Chart.AxisTick`: a `g` moved to the tick, on the axis' edge (`data-edge` on the axis says
 * which). Draw its mark and text from `0, 0`.
 */
export function ChartAxisTick(props: ChartAxisTickProps): React.ReactElement {
    const { tick, children, ...rest } = props;
    const axis = React.useContext(AxisContext);
    if (!axis) throw new Error("Chart.AxisTick must be inside <Chart.Axis>");
    const transform =
        axis.dimension === "x"
            ? `translate(${tick.position} ${axis.edgePosition})`
            : `translate(${axis.edgePosition} ${tick.position})`;
    return useRenderElement("g", rest, {
        state: { tick, axis },
        props: {
            ...dataAttributes({
                "chart-part": "axis-tick",
                dimension: axis.dimension,
                value: tick.value,
            }),
            transform,
            children,
        },
    });
}
