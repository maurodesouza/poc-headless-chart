import type { PointRef } from "@poc/chart";
import * as React from "react";
import { useChartContext, useModelValue } from "../hooks/internal.ts";
import { useChartView } from "../hooks/use-chart-view.ts";
import { MemoCall } from "../utils/memo-call.tsx";
import {
    dataAttributes,
    type SvgPartProps,
    useRenderElement,
} from "../utils/use-render.ts";
import { PlotClipContext } from "./chart-plot.tsx";
import { ChartPoint, type ChartPointDatum } from "./chart-point.tsx";

/** The selected points' layer state. */
export interface ChartSelectedPointsState {
    readonly count: number;
}

export type ChartSelectedPointsProps = SvgPartProps<
    ChartSelectedPointsState,
    SVGGElement
> & {
    /** called per selected point of a visible series (default: a bare `Chart.Point`) */
    children?: (point: ChartPointDatum) => React.ReactNode;
};

const defaultPoint = (point: ChartPointDatum) => <ChartPoint point={point} />;

/**
 * `Chart.SelectedPoints`: a `g` (clipped to the plot) with a mark per selected point, wherever
 * the series is drawn: the way a canvas chart shows its selection in the DOM layer, with
 * `className` and `data-*` like any part. A point of a hidden series, or past its data's end, is
 * left out.
 */
export function ChartSelectedPoints(
    props: ChartSelectedPointsProps,
): React.ReactElement {
    const { children, ...rest } = props;
    const { data } = useChartContext();
    const clipId = React.useContext(PlotClipContext);
    const selection = useModelValue((state) => state.selection);
    const view = useChartView();
    const points = React.useMemo(
        () => datumsOf(selection, view, data),
        [selection, view, data],
    );
    const render = children ?? defaultPoint;
    return useRenderElement("g", rest, {
        state: { count: points.length },
        props: {
            ...dataAttributes({ "chart-part": "selected-points" }),
            clipPath: clipId ? `url(#${clipId})` : undefined,
            children: points.map((point) => (
                <MemoCall
                    key={`${point.seriesId}\u0000${point.index}`}
                    render={render}
                    args={[point]}
                />
            )),
        },
    });
}

/** The selected points' values and pixels, from the view's scales. */
function datumsOf(
    selection: readonly PointRef[],
    view: ReturnType<typeof useChartView>,
    data: ReturnType<typeof useChartContext>["data"],
): ChartPointDatum[] {
    const list: ChartPointDatum[] = [];
    for (const ref of selection) {
        const series = view.series.find(
            (entry) => entry.seriesId === ref.seriesId,
        );
        const stored = data.get(ref.seriesId);
        if (!series || !stored || ref.index >= stored.length) continue;
        const xScale = view.axisBy[series.xAxisId]?.scale;
        const yScale = view.axisBy[series.yAxisId]?.scale;
        if (!xScale || !yScale) continue;
        const x = stored.x[ref.index] as number;
        const y = stored.y[ref.index] as number;
        const px =
            xScale.kind === "band"
                ? xScale.position(ref.index) + xScale.bandwidth / 2
                : xScale.map(x);
        const py = yScale.kind === "band" ? Number.NaN : yScale.map(y);
        list.push({ seriesId: ref.seriesId, index: ref.index, x, y, px, py });
    }
    return list;
}
