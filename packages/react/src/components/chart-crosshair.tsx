import type { Hover, PlotRect } from "@poc/chart";
import * as React from "react";
import { useEngineValue } from "../hooks/internal.ts";
import { useChartHover } from "../hooks/use-chart-hover.ts";
import {
    dataAttributes,
    type SvgPartProps,
    useRenderElement,
} from "../utils/use-render.ts";

/** The crosshair's state: the hover (never null while the crosshair is rendered) and the plot. */
export interface ChartCrosshairState {
    readonly hover: Hover;
    readonly plot: PlotRect;
    /** a point is under the pointer */
    readonly targeted: boolean;
}

export type ChartCrosshairProps = SvgPartProps<
    ChartCrosshairState,
    SVGGElement
> & {
    /** default: `Chart.CrosshairLine` and `Chart.CrosshairMarker` */
    children?:
        | React.ReactNode
        | ((state: ChartCrosshairState) => React.ReactNode);
};

const CrosshairContext = React.createContext<ChartCrosshairState | null>(null);

function useCrosshair(part: string): ChartCrosshairState {
    const state = React.useContext(CrosshairContext);
    if (!state)
        throw new Error(`Chart.${part} must be inside <Chart.Crosshair>`);
    return state;
}

/**
 * `Chart.Crosshair`: a `g` rendered only while the pointer is over the plot. The only parts that
 * re-render on a pointer move are the crosshair and the tooltip.
 */
export function ChartCrosshair(
    props: ChartCrosshairProps,
): React.ReactElement | null {
    const hover = useChartHover();
    return hover ? <CrosshairGroup {...props} hover={hover} /> : null;
}

function CrosshairGroup(props: ChartCrosshairProps & { hover: Hover }) {
    const { hover, children, ...rest } = props;
    const plot = useEngineValue(["view"], (engine) => engine.get("view").plot);
    const state: ChartCrosshairState = {
        hover,
        plot,
        targeted: hover.target !== null,
    };
    const content =
        typeof children === "function"
            ? children(state)
            : (children ?? (
                  <>
                      <ChartCrosshairLine />
                      <ChartCrosshairMarker />
                  </>
              ));
    return useRenderElement("g", rest, {
        state,
        props: {
            ...dataAttributes({
                "chart-part": "crosshair",
                targeted: state.targeted,
            }),
            pointerEvents: "none",
            children: (
                <CrosshairContext.Provider value={state}>
                    {content}
                </CrosshairContext.Provider>
            ),
        },
    });
}

export type ChartCrosshairLineProps = SvgPartProps<
    ChartCrosshairState,
    SVGLineElement,
    "x1" | "x2" | "y1" | "y2"
> & {
    /** vertical (default) at the target's x, or horizontal at its y */
    dimension?: "x" | "y";
};

/** `Chart.CrosshairLine`: a `line` across the plot through the point under the pointer. */
export function ChartCrosshairLine(
    props: ChartCrosshairLineProps,
): React.ReactElement {
    const { dimension = "x", ...rest } = props;
    const state = useCrosshair("CrosshairLine");
    const { hover, plot } = state;
    const x = hover.target?.px ?? hover.x;
    const y = hover.target?.py ?? hover.y;
    const line =
        dimension === "x"
            ? { x1: x, x2: x, y1: plot.y, y2: plot.y + plot.height }
            : { x1: plot.x, x2: plot.x + plot.width, y1: y, y2: y };
    return useRenderElement("line", rest, {
        state,
        props: {
            ...dataAttributes({ "chart-part": "crosshair-line", dimension }),
            ...line,
        },
    });
}

export type ChartCrosshairMarkerProps = SvgPartProps<
    ChartCrosshairState,
    SVGCircleElement,
    "cx" | "cy"
>;

/** `Chart.CrosshairMarker`: a `circle` on the point under the pointer (none without one). */
export function ChartCrosshairMarker(
    props: ChartCrosshairMarkerProps,
): React.ReactElement | null {
    const state = useCrosshair("CrosshairMarker");
    const target = state.hover.target;
    const element = useRenderElement("circle", props, {
        state,
        props: {
            ...dataAttributes({
                "chart-part": "crosshair-marker",
                "series-id": target?.seriesId,
            }),
            cx: target?.px ?? 0,
            cy: target?.py ?? 0,
            r: 4,
        },
    });
    return target ? element : null;
}
