import type { SeriesKind, SeriesView } from "@poc/chart";
import * as React from "react";
import { SeriesContext, useEngineValue } from "../hooks/internal.ts";
import {
    type ChartSeriesState,
    useChartSeries,
} from "../hooks/use-chart-series.ts";
import { MemoCall } from "../utils/memo-call.tsx";
import { type SvgPartProps, useRenderElement } from "../utils/use-render.ts";
import { PlotClipContext } from "./chart-plot.tsx";

/** The series layer's state. */
export interface ChartSeriesLayerState {
    readonly count: number;
}

export type ChartSeriesProps = SvgPartProps<
    ChartSeriesLayerState,
    SVGGElement
> & {
    /** only the series of these kinds */
    kind?: SeriesKind | readonly SeriesKind[];
    /**
     * Called once per visible series, inside its `g` (`Chart.SeriesItem`); a stable function
     * re-renders only the series whose geometry changed.
     */
    children: (series: SeriesView) => React.ReactNode;
    /** props of each series' `g`, or a function of its state */
    itemClassName?: string | ((state: ChartSeriesState) => string | undefined);
};

/** One series' `g`. */
function SeriesItem(props: {
    series: SeriesView;
    className?:
        | string
        | ((state: ChartSeriesState) => string | undefined)
        | undefined;
    draw: (series: SeriesView) => React.ReactNode;
}) {
    const { state, props: own } = useChartSeries(props.series);
    return useRenderElement(
        "g",
        { className: props.className },
        {
            state,
            props: {
                ...own,
                "data-chart-part": "series",
                children: (
                    <SeriesContext.Provider value={props.series}>
                        <MemoCall render={props.draw} args={[props.series]} />
                    </SeriesContext.Provider>
                ),
            },
        },
    );
}

const MemoSeriesItem = React.memo(SeriesItem);

/**
 * `Chart.Series`: the series layer (a `g` clipped to the plot), and a `g` per visible series
 * (`data-chart-part="series"`, `data-series-id`, `data-kind`, `data-selected`) around the app's
 * children for it.
 */
export function ChartSeries(props: ChartSeriesProps): React.ReactElement {
    const { kind, children, itemClassName, ...rest } = props;
    const clipId = React.useContext(PlotClipContext);
    const all = useEngineValue(["view"], (engine) => engine.get("view").series);
    const kinds =
        kind === undefined ? undefined : Array.isArray(kind) ? kind : [kind];
    const series = kinds
        ? all.filter((view) => kinds.includes(view.kind))
        : all;
    return useRenderElement("g", rest, {
        state: { count: series.length },
        props: {
            "data-chart-part": "series-layer",
            clipPath: clipId ? `url(#${clipId})` : undefined,
            children: series.map((view) => (
                <MemoSeriesItem
                    key={view.seriesId}
                    series={view}
                    className={itemClassName}
                    draw={children}
                />
            )),
        },
    });
}
