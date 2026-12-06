import { type Mark, markPath } from "@poc/chart";
import type * as React from "react";
import { useEngineValue, useModelValue } from "../hooks/internal.ts";
import {
    dataAttributes,
    type SvgPartProps,
    useRenderElement,
} from "../utils/use-render.ts";

/** A mark's state. */
export interface ChartMarkState {
    readonly mark: Mark;
    readonly selected: boolean;
    /** the pointer is over it */
    readonly hovered: boolean;
    /** it is the keyboard's focused point */
    readonly focused: boolean;
    /** a pie slice pulled out (`slice.explode`) */
    readonly exploded: boolean;
}

export type ChartMarkProps = SvgPartProps<
    ChartMarkState,
    SVGPathElement,
    "d"
> & {
    mark: Mark;
};

const same = (
    point: { seriesId: string; index: number } | null | undefined,
    mark: Mark,
) => point?.seriesId === mark.seriesId && point.index === mark.index;

/**
 * `Chart.Mark`: one mark of the chart's layout as a `path` (a slice, a bar, a cell, a node, a
 * link, a region), placed by the core. Its look is the app's: `className` from the state
 * (`data-selected`, `data-hovered`, `data-depth`, `data-part`, ...).
 */
export function ChartMark(props: ChartMarkProps): React.ReactElement {
    const { mark, ...rest } = props;
    const selected = useModelValue((state) =>
        state.selection.some((point) => same(point, mark)),
    );
    const focused = useModelValue((state) => same(state.focusedPoint, mark));
    const exploded = useModelValue(
        (state) => state.exploded?.some((point) => same(point, mark)) ?? false,
    );
    const hovered = useEngineValue(["hover"], (engine) =>
        same(engine.get("hover")?.target, mark),
    );
    return useRenderElement("path", rest, {
        state: { mark, selected, hovered, focused, exploded },
        props: {
            ...dataAttributes({
                "chart-part": "mark",
                "series-id": mark.seriesId,
                index: mark.index,
                shape: mark.shape.type,
                part: mark.part,
                depth: mark.depth,
                selected,
                hovered,
                focused,
                exploded,
            }),
            d: markPath(mark.shape),
            // a polygon's holes, as the canvas and WebGL fill them (a class can still override it)
            ...(mark.shape.type === "polygon"
                ? { fillRule: "evenodd" as const }
                : {}),
        },
    });
}
