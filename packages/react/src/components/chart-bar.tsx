import type { BarRect } from "@poc/chart";
import type * as React from "react";
import { useEngineValue, useModelValue } from "../hooks/internal.ts";
import {
    dataAttributes,
    type SvgPartProps,
    useRenderElement,
} from "../utils/use-render.ts";

/** A bar's state. */
export interface ChartBarState {
    readonly bar: BarRect;
    readonly selected: boolean;
    /** the pointer is over this bar's point */
    readonly hovered: boolean;
}

export type ChartBarProps = SvgPartProps<
    ChartBarState,
    SVGRectElement,
    "x" | "y" | "width" | "height"
> & {
    bar: BarRect;
};

/** `Chart.Bar`: one bar's `rect`, placed by the engine. */
export function ChartBar(props: ChartBarProps): React.ReactElement {
    const { bar, ...rest } = props;
    const selected = useModelValue((state) =>
        state.selection.some(
            (point) =>
                point.seriesId === bar.seriesId && point.index === bar.index,
        ),
    );
    const hovered = useEngineValue(["hover"], (engine) => {
        const target = engine.get("hover")?.target;
        return target?.seriesId === bar.seriesId && target.index === bar.index;
    });
    return useRenderElement("rect", rest, {
        state: { bar, selected, hovered },
        props: {
            ...dataAttributes({
                "chart-part": "bar",
                "series-id": bar.seriesId,
                index: bar.index,
                selected,
                hovered,
                negative: bar.value < 0,
            }),
            x: bar.x,
            y: bar.y,
            width: bar.width,
            height: bar.height,
        },
    });
}
