import type { SeriesDescriptor } from "@poc/chart";
import type * as React from "react";
import { useModelValue } from "../hooks/internal.ts";
import { MemoCall } from "../utils/memo-call.tsx";
import { type HtmlPartProps, useRenderElement } from "../utils/use-render.ts";

/** The legend's state. */
export interface ChartLegendState {
    readonly series: readonly SeriesDescriptor[];
}

export type ChartLegendProps = HtmlPartProps<
    ChartLegendState,
    HTMLDivElement
> & {
    /** called per series, shown or hidden (put a `Chart.LegendItem` in it) */
    children: (series: SeriesDescriptor) => React.ReactNode;
};

/** `Chart.Legend`: a `div` with an entry per series of the document. */
export function ChartLegend(props: ChartLegendProps): React.ReactElement {
    const { children, ...rest } = props;
    const series = useModelValue((state) => state.series);
    return useRenderElement("div", rest, {
        state: { series },
        props: {
            "data-chart-part": "legend",
            children: series.map((descriptor) => (
                <MemoCall
                    key={descriptor.id}
                    render={children}
                    args={[descriptor]}
                />
            )),
        },
    });
}
