import type { Hover, HoverTarget, PlotRect } from "@poc/chart";
import type * as React from "react";
import { useEngineValue } from "../hooks/internal.ts";
import { useChartHover } from "../hooks/use-chart-hover.ts";
import {
    dataAttributes,
    type HtmlPartProps,
    useRenderElement,
} from "../utils/use-render.ts";

/** The tooltip's state. */
export interface ChartTooltipState {
    readonly target: HoverTarget;
    readonly hover: Hover;
    readonly plot: PlotRect;
    /** the side of the target the tooltip should open on to stay inside the plot (physical) */
    readonly side: "left" | "right";
}

export type ChartTooltipProps = HtmlPartProps<
    ChartTooltipState,
    HTMLDivElement
> & {
    /** the tooltip's content: the app's text for the point */
    children: (
        target: HoverTarget,
        state: ChartTooltipState,
    ) => React.ReactNode;
};

/**
 * `Chart.Tooltip`: a `div` over the chart, its top-left corner on the point under the pointer
 * (`transform: translate(...)`, structural); rendered only while there is one. The app offsets
 * it (Tailwind's `translate-*` is a separate CSS property) and gives it its content.
 */
export function ChartTooltip(
    props: ChartTooltipProps,
): React.ReactElement | null {
    const hover = useChartHover();
    if (!hover?.target) return null;
    return <TooltipElement {...props} hover={hover} target={hover.target} />;
}

function TooltipElement(
    props: ChartTooltipProps & { hover: Hover; target: HoverTarget },
) {
    const { hover, target, children, ...rest } = props;
    const plot = useEngineValue(["view"], (engine) => engine.get("view").plot);
    const side = target.px > plot.x + plot.width / 2 ? "left" : "right";
    const state: ChartTooltipState = { target, hover, plot, side };
    return useRenderElement("div", rest, {
        state,
        props: {
            ...dataAttributes({
                "chart-part": "tooltip",
                "series-id": target.seriesId,
                side,
            }),
            children: children(target, state),
        },
        style: {
            position: "absolute",
            left: 0,
            top: 0,
            transform: `translate(${target.px}px, ${target.py}px)`,
            pointerEvents: "none",
        },
    });
}
