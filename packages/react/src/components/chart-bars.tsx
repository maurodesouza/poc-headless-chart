import type { BarRect, SeriesView } from "@poc/chart";
import type * as React from "react";
import { useSeriesView } from "../hooks/internal.ts";
import { MemoCall } from "../utils/memo-call.tsx";
import { ChartBar } from "./chart-bar.tsx";

export interface ChartBarsProps {
    /** the series (default: the enclosing `Chart.Series` call's) */
    series?: SeriesView;
    /** called per bar (default: a bare `Chart.Bar`); a stable function re-renders the fewest */
    children?: (bar: BarRect) => React.ReactNode;
}

const defaultBar = (bar: BarRect) => <ChartBar bar={bar} />;

/** `Chart.Bars`: a bar series' bars, one `Chart.Bar` (or the app's children) per category. */
export function ChartBars(props: ChartBarsProps): React.ReactElement {
    const view = useSeriesView(props.series);
    const render = props.children ?? defaultBar;
    return (
        <>
            {view.bars.map((bar) => (
                <MemoCall key={bar.index} render={render} args={[bar]} />
            ))}
        </>
    );
}
