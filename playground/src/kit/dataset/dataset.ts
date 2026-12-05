// The scenarios' data stores, built once per page: 3 random walks of 1 M points (the Q1 volume),
// and the small categorical set of the bar charts.
import { type ChartData, createChartData } from "@poc/chart-react";
import { categorySeries, randomWalk } from "@poc/datasets";

/** 1 M points per series, one a minute from 2025-01-01 (about 694 days). */
const WALK_POINTS = 1_000_000;

let walks: ChartData | undefined;

function buildWalks(): ChartData {
    const data = createChartData();
    randomWalk({ points: WALK_POINTS, series: 3, seed: 1 }).forEach(
        (series, index) => {
            data.set(`walk-${index + 1}`, series);
        },
    );
    return data;
}

export const dataset = {
    walkPoints: WALK_POINTS,
    walkIds: ["walk-1", "walk-2", "walk-3"] as const,
    /** the 3 × 1 M random walks, shared by the scenarios of one page */
    walks: (): ChartData => {
        walks ??= buildWalks();
        return walks;
    },
    /** twelve months × three series of values in [10, 100) */
    months: (): { data: ChartData; categories: readonly string[] } => {
        const set = categorySeries({ categories: 12, series: 3, seed: 7 });
        const data = createChartData();
        const x = new Float64Array(set.categories.length).map(
            (_, index) => index,
        );
        set.values.forEach((values, index) => {
            data.set(`product-${index + 1}`, { x, y: values });
        });
        return { data, categories: set.categories };
    },
};
