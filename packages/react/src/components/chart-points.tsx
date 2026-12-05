import type { SeriesView } from "@poc/chart";
import * as React from "react";
import { useChartContext, useSeriesView } from "../hooks/internal.ts";
import { MemoCall } from "../utils/memo-call.tsx";
import { ChartPoint, type ChartPointDatum } from "./chart-point.tsx";

export interface ChartPointsProps {
    /** the series (default: the enclosing `Chart.Series` call's) */
    series?: SeriesView;
    /** called per drawn point (default: a bare `Chart.Point`) */
    children?: (point: ChartPointDatum) => React.ReactNode;
}

/** The most points drawn as elements. */
const MAX_POINTS = 5000;

const defaultPoint = (point: ChartPointDatum) => <ChartPoint point={point} />;

/**
 * `Chart.Points`: a series' points, one `Chart.Point` (or the app's children) each. For small
 * sets: while the series is downsampled (more points than pixels), or draws more than
 * `MAX_POINTS` (a large scatter: a canvas' job), it renders none, as a mark per point would be the
 * DOM the downsampling avoids.
 */
export function ChartPoints(
    props: ChartPointsProps,
): React.ReactElement | null {
    const view = useSeriesView(props.series);
    const { data } = useChartContext();
    const render = props.children ?? defaultPoint;
    const points = React.useMemo(() => {
        const stored = data.get(view.seriesId);
        if (!stored || view.downsampled || view.length > MAX_POINTS) return [];
        const list: ChartPointDatum[] = [];
        for (let i = 0; i < view.length; i++) {
            const index = view.start + i;
            list.push({
                seriesId: view.seriesId,
                index,
                x: stored.x[index] as number,
                y: stored.y[index] as number,
                px: view.points[i * 2] as number,
                py: view.points[i * 2 + 1] as number,
            });
        }
        return list;
    }, [data, view]);
    return (
        <>
            {points.map((point) => (
                <MemoCall key={point.index} render={render} args={[point]} />
            ))}
        </>
    );
}
