import type { PlotRect } from "@poc/chart";
import * as React from "react";
import {
    useChartContext,
    useEngineValue,
    useModelValue,
} from "../hooks/internal.ts";
import { useChartGesture } from "../hooks/use-chart-gesture.ts";
import {
    dataAttributes,
    type SvgPartProps,
    useRenderElement,
} from "../utils/use-render.ts";

/** The plot's state. */
export interface ChartPlotState {
    readonly zoomed: boolean;
    readonly panning: boolean;
    readonly brushing: boolean;
    readonly zooming: boolean;
    readonly hovering: boolean;
    /** the plot has the DOM focus */
    readonly focused: boolean;
    /** it has it from the keyboard (`:focus-visible`, or a key pressed after a click) */
    readonly focusVisible: boolean;
}

export type ChartPlotProps = SvgPartProps<ChartPlotState, SVGSVGElement> & {
    children?: React.ReactNode;
};

/** The id of the plot's clip path, for the series layer. */
export const PlotClipContext = React.createContext<string | undefined>(
    undefined,
);

/** @internal The plot area's rectangle in a clip path (re-renders when the plot moves only). */
export function PlotClip(props: { id: string }) {
    const plot: PlotRect = useEngineValue(
        ["view"],
        (engine) => engine.get("view").plot,
    );
    return (
        <defs data-chart-part="defs">
            <clipPath id={props.id} data-chart-part="plot-clip">
                <rect
                    data-chart-part="plot-clip-rect"
                    x={plot.x}
                    y={plot.y}
                    width={Math.max(0, plot.width)}
                    height={Math.max(0, plot.height)}
                />
            </clipPath>
        </defs>
    );
}

/**
 * `Chart.Plot`: the `svg` the chart draws in, over the whole root. The engine measures it and
 * listens to its gestures (wheel zoom, drag pan, shift-drag brush, hover, click to select,
 * double click to reset) and keys (arrows, Home/End, PageUp/PageDown, +/-, Enter, Escape).
 * It is the chart's one tab stop: `tabIndex={0}` and `role="group"` by default; its accessible
 * name (`aria-label`) and `aria-roledescription` are the app's text.
 */
export function ChartPlot(props: ChartPlotProps): React.ReactElement {
    const { children, ...rest } = props;
    const { engine } = useChartContext();
    const clipId = React.useId();
    const attach = React.useCallback(
        (element: Element | null) =>
            element ? engine.adapter.attach(element) : undefined,
        [engine],
    );
    const zoomed = useModelValue(
        (state) => Object.keys(state.viewport).length > 0,
    );
    const hovering = useEngineValue(["hover"], (engine) =>
        engine.is("hovering"),
    );
    const focused = useEngineValue(["focus"], (engine) => engine.is("focused"));
    const focusVisible = useEngineValue(["focus"], (engine) =>
        engine.is("focus-visible"),
    );
    const gesture = useChartGesture();
    const state: ChartPlotState = {
        zoomed,
        hovering,
        focused,
        focusVisible,
        ...gesture,
    };
    return useRenderElement("svg", rest, {
        state,
        ref: attach,
        props: {
            ...dataAttributes({
                "chart-part": "plot",
                zoomed,
                hovering,
                focused,
                "focus-visible": focusVisible,
                panning: gesture.panning,
                brushing: gesture.brushing,
                zooming: gesture.zooming,
            }),
            tabIndex: 0,
            role: "group",
            children: (
                <PlotClipContext.Provider value={clipId}>
                    <PlotClip id={clipId} />
                    {children}
                </PlotClipContext.Provider>
            ),
        },
        style: {
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            overflow: "hidden",
        },
    });
}
