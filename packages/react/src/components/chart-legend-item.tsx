import type * as React from "react";
import {
    type ChartLegendItemState,
    useChartLegendItem,
} from "../hooks/use-chart-legend-item.ts";
import { type HtmlPartProps, useRenderElement } from "../utils/use-render.ts";

export type ChartLegendItemProps = HtmlPartProps<
    ChartLegendItemState,
    HTMLButtonElement,
    "aria-pressed"
> & {
    seriesId: string;
    /** the app's label (the series' name): no text of the adapter's */
    children?: React.ReactNode;
};

/**
 * `Chart.LegendItem`: a toggle `button` for a series (`aria-pressed` while shown, `data-hidden`
 * while hidden): a click runs `series.toggle`.
 */
export function ChartLegendItem(
    props: ChartLegendItemProps,
): React.ReactElement {
    const { seriesId, children, ...rest } = props;
    const { state, props: own } = useChartLegendItem(seriesId);
    return useRenderElement("button", rest, {
        state,
        props: { ...own, type: "button", children },
    });
}
