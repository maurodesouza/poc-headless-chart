import type * as React from "react";
import { useEngineValue, useModelValue } from "../hooks/internal.ts";
import {
    dataAttributes,
    type SvgPartProps,
    useRenderElement,
} from "../utils/use-render.ts";

/** A drawn point: its series, its index in the series' data, its values and its pixels. */
export interface ChartPointDatum {
    readonly seriesId: string;
    readonly index: number;
    readonly x: number;
    readonly y: number;
    readonly px: number;
    readonly py: number;
}

/** A point's state. */
export interface ChartPointState {
    readonly point: ChartPointDatum;
    readonly selected: boolean;
    readonly hovered: boolean;
}

export type ChartPointProps = SvgPartProps<
    ChartPointState,
    SVGCircleElement,
    "cx" | "cy"
> & {
    point: ChartPointDatum;
};

/** `Chart.Point`: a point's `circle` at its pixels (radius 3 until the app's `r`). */
export function ChartPoint(props: ChartPointProps): React.ReactElement {
    const { point, ...rest } = props;
    const selected = useModelValue((state) =>
        state.selection.some(
            (entry) =>
                entry.seriesId === point.seriesId &&
                entry.index === point.index,
        ),
    );
    const hovered = useEngineValue(["hover"], (engine) => {
        const target = engine.get("hover")?.target;
        return (
            target?.seriesId === point.seriesId && target.index === point.index
        );
    });
    return useRenderElement("circle", rest, {
        state: { point, selected, hovered },
        props: {
            ...dataAttributes({
                "chart-part": "point",
                "series-id": point.seriesId,
                index: point.index,
                selected,
                hovered,
            }),
            cx: point.px,
            cy: point.py,
            r: 3,
        },
    });
}
