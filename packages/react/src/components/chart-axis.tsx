import type { Tick } from "@poc/chart";
import * as React from "react";
import {
    type AxisEdge,
    type ChartAxisState,
    useChartAxis,
} from "../hooks/use-chart-axis.ts";
import { MemoCall } from "../utils/memo-call.tsx";
import { type SvgPartProps, useRenderElement } from "../utils/use-render.ts";

export type ChartAxisProps = SvgPartProps<ChartAxisState, SVGGElement> & {
    axisId: string;
    /** the plot edge it is drawn on (default: `bottom` for x, `start` for y) */
    edge?: AxisEdge;
    /**
     * The axis' content: a function called per tick (wrap it in `Chart.AxisTick` to place it), or
     * nodes (`Chart.AxisLine`, a title). The tick's text is the app's: no text here.
     */
    children?:
        | React.ReactNode
        | ((tick: Tick, axis: ChartAxisState) => React.ReactNode);
};

/** The axis of the enclosing `Chart.Axis`. */
export const AxisContext = React.createContext<ChartAxisState | null>(null);

/** `Chart.Axis`: an axis' `g` and its ticks. */
export function ChartAxis(props: ChartAxisProps): React.ReactElement {
    const { axisId, edge, children, ...rest } = props;
    const { state, props: own } = useChartAxis(axisId, edge);
    const content =
        typeof children === "function"
            ? state.ticks.map((tick) => (
                  <MemoCall
                      key={tick.value}
                      render={children}
                      args={[tick, state]}
                  />
              ))
            : children;
    return useRenderElement("g", rest, {
        state,
        props: {
            ...own,
            "data-chart-part": "axis",
            children: (
                <AxisContext.Provider value={state}>
                    {content}
                </AxisContext.Provider>
            ),
        },
    });
}
