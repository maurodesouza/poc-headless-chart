import type { Tick } from "@poc/chart";
import type * as React from "react";
import { type ChartAxisState, useChartAxis } from "../hooks/use-chart-axis.ts";
import {
    dataAttributes,
    type SvgPartProps,
    useRenderElement,
} from "../utils/use-render.ts";

/** A gridline's state. */
export interface ChartGridlineState {
    readonly tick: Tick;
    readonly axis: ChartAxisState;
}

export type ChartGridlinesProps = SvgPartProps<ChartAxisState, SVGGElement> & {
    axisId: string;
    /** each gridline's class name, or a function of its state */
    lineClassName?:
        | string
        | ((state: ChartGridlineState) => string | undefined);
};

function Gridline(props: {
    tick: Tick;
    axis: ChartAxisState;
    className: ChartGridlinesProps["lineClassName"];
}) {
    const { tick, axis } = props;
    const { plot } = axis;
    const line =
        axis.dimension === "x"
            ? {
                  x1: tick.position,
                  x2: tick.position,
                  y1: plot.y,
                  y2: plot.y + plot.height,
              }
            : {
                  x1: plot.x,
                  x2: plot.x + plot.width,
                  y1: tick.position,
                  y2: tick.position,
              };
    return useRenderElement(
        "line",
        { className: props.className },
        {
            state: { tick, axis },
            props: {
                ...dataAttributes({
                    "chart-part": "gridline",
                    dimension: axis.dimension,
                }),
                ...line,
            },
        },
    );
}

/** `Chart.Gridlines`: a `line` across the plot at each tick of an axis. */
export function ChartGridlines(props: ChartGridlinesProps): React.ReactElement {
    const { axisId, lineClassName, ...rest } = props;
    const { state, props: own } = useChartAxis(axisId);
    return useRenderElement("g", rest, {
        state,
        props: {
            ...own,
            "data-chart-part": "gridlines",
            children: state.ticks.map((tick) => (
                <Gridline
                    key={tick.value}
                    tick={tick}
                    axis={state}
                    className={lineClassName}
                />
            )),
        },
    });
}
