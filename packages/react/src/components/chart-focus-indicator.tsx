import type { FocusTarget, PlotRect } from "@poc/chart";
import type * as React from "react";
import { useEngineValue } from "../hooks/internal.ts";
import {
    dataAttributes,
    type SvgPartProps,
    useRenderElement,
} from "../utils/use-render.ts";

/** The focus indicator's state: the focused point and the plot. */
export interface ChartFocusIndicatorState {
    readonly target: FocusTarget;
    readonly plot: PlotRect;
}

export type ChartFocusIndicatorProps = SvgPartProps<
    ChartFocusIndicatorState,
    SVGCircleElement,
    "cx" | "cy"
>;

/**
 * `Chart.FocusIndicator`: a `circle` on the keyboard's focused point, rendered while the plot has
 * the keyboard focus (`:focus-visible`) and the point is in view. Inside `Chart.Plot`, over the
 * marks (SVG or canvas); its look is the app's (`className`, `r`).
 */
export function ChartFocusIndicator(
    props: ChartFocusIndicatorProps,
): React.ReactElement | null {
    const visible = useEngineValue(["focus"], (engine) =>
        engine.is("focus-visible"),
    );
    const target = useEngineValue(["view", "focus"], (engine) =>
        engine.get("focused-point"),
    );
    if (!visible || !target?.inPlot) return null;
    return <FocusCircle {...props} focus={target} />;
}

function FocusCircle(props: ChartFocusIndicatorProps & { focus: FocusTarget }) {
    const { focus: target, ...rest } = props;
    const plot = useEngineValue(["view"], (engine) => engine.get("view").plot);
    return useRenderElement("circle", rest, {
        state: { target, plot },
        props: {
            ...dataAttributes({
                "chart-part": "focus-indicator",
                focused: true,
                "series-id": target.seriesId,
                index: target.index,
            }),
            cx: target.px,
            cy: target.py,
            r: 5,
            pointerEvents: "none",
        },
    });
}
