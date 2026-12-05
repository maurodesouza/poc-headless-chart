import type { SeriesView } from "@poc/chart";
import type * as React from "react";
import {
    type ChartSeriesState,
    useChartSeries,
} from "../hooks/use-chart-series.ts";
import { type SvgPartProps, useRenderElement } from "../utils/use-render.ts";

export type ChartLineProps = SvgPartProps<
    ChartSeriesState,
    SVGPathElement,
    "d"
> & {
    /** the series (default: the enclosing `Chart.Series` call's) */
    series?: SeriesView;
};

/** `Chart.Line`: a line series' `path` (the downsampled line). Unstyled: no fill, no stroke. */
export function ChartLine(props: ChartLineProps): React.ReactElement {
    const { series, ...rest } = props;
    const { state, props: own } = useChartSeries(series);
    return useRenderElement("path", rest, {
        state,
        props: { ...own, "data-chart-part": "line", d: state.series.path },
    });
}
