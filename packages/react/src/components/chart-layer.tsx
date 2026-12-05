import * as React from "react";
import {
    type ChartGesture,
    useChartGesture,
} from "../hooks/use-chart-gesture.ts";
import {
    dataAttributes,
    type SvgPartProps,
    useRenderElement,
} from "../utils/use-render.ts";
import { PlotClip, PlotClipContext } from "./chart-plot.tsx";

/** A layer's state: the gesture under way. */
export type ChartLayerState = ChartGesture;

export type ChartLayerProps = SvgPartProps<ChartLayerState, SVGSVGElement> & {
    children?: React.ReactNode;
};

/**
 * `Chart.Layer`: an `svg` over the whole root, like `Chart.Plot`, that takes no pointer input
 * (`pointer-events: none`), for the SVG parts that go *under* a canvas (gridlines, bands). The
 * layers stack in document order: a `Chart.Layer`, then `ChartCanvas`, then `Chart.Plot` on top,
 * which takes the gestures and holds the axes, crosshair, brush and selection over the marks.
 */
export function ChartLayer(props: ChartLayerProps): React.ReactElement {
    const { children, ...rest } = props;
    const clipId = React.useId();
    const gesture = useChartGesture();
    return useRenderElement("svg", rest, {
        state: gesture,
        props: {
            ...dataAttributes({ "chart-part": "layer" }),
            "aria-hidden": true,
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
            pointerEvents: "none",
        },
    });
}
