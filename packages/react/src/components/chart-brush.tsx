import type { Brush, PlotRect } from "@poc/chart";
import type * as React from "react";
import { useChartContext, useEngineValue } from "../hooks/internal.ts";
import {
    dataAttributes,
    type SvgPartProps,
    useRenderElement,
} from "../utils/use-render.ts";

/** The brush's state. */
export interface ChartBrushState {
    readonly brush: Brush;
    readonly plot: PlotRect;
    readonly brushing: boolean;
}

export type ChartBrushProps = SvgPartProps<
    ChartBrushState,
    SVGRectElement,
    "x" | "y" | "width" | "height"
>;

interface BrushRect {
    readonly brush: Brush;
    readonly x: number;
    readonly width: number;
}

/** `Chart.Brush`: the brushed range's `rect`, across the plot (shift-drag draws it). */
export function ChartBrush(props: ChartBrushProps): React.ReactElement | null {
    const { model } = useChartContext();
    // the engine emits "view" after every commit, so the brush is re-read with the view
    const rect = useEngineValue(
        ["view"],
        (engine): BrushRect | null => {
            const view = engine.get("view");
            const brush = model.get("brush");
            if (!brush) return null;
            const axis = view.axisBy[brush.axisId];
            if (!axis || axis.scale.kind === "band") return null;
            const a = axis.scale.map(brush.range[0]);
            const b = axis.scale.map(brush.range[1]);
            return { brush, x: Math.min(a, b), width: Math.abs(b - a) };
        },
        sameRect,
    );
    const plot = useEngineValue(["view"], (engine) => engine.get("view").plot);
    const brushing = useEngineValue(["gesture", "view"], (engine) =>
        engine.is("brushing"),
    );
    if (!rect) return null;
    return (
        <BrushElement {...props} rect={rect} plot={plot} brushing={brushing} />
    );
}

function sameRect(a: BrushRect | null, b: BrushRect | null): boolean {
    return (
        a === b ||
        (a !== null &&
            b !== null &&
            a.brush === b.brush &&
            a.x === b.x &&
            a.width === b.width)
    );
}

function BrushElement(
    props: ChartBrushProps & {
        rect: BrushRect;
        plot: PlotRect;
        brushing: boolean;
    },
) {
    const { rect, plot, brushing, ...rest } = props;
    return useRenderElement("rect", rest, {
        state: { brush: rect.brush, plot, brushing },
        props: {
            ...dataAttributes({
                "chart-part": "brush",
                "axis-id": rect.brush.axisId,
                brushing,
            }),
            x: rect.x,
            y: plot.y,
            width: rect.width,
            height: plot.height,
            pointerEvents: "none",
        },
    });
}
