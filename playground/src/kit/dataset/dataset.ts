// The scenarios' data stores, built once per page: 3 random walks of 1 M points (the Q1 volume),
// 10 of them (the Q7 stress volume), clustered scatter points (300 k for Q2, 1 M for Q7), and the
// small categorical set of the bar charts.
import {
    type ChartData,
    type ChartDocument,
    createChartData,
} from "@poc/chart-react";
import {
    categorySeries,
    clusteredScatter,
    randomWalk,
    requestScatter,
    type ScatterSeries,
    scatterSeries,
} from "@poc/datasets";

/** 1 M points per series, one a minute from 2025-01-01 (about 694 days). */
const WALK_POINTS = 1_000_000;

/** 300 k scatter points in six clusters (the Q2 volume). */
const SCATTER_POINTS = 300_000;

/** Q7's stress volumes: 1 M scatter points, 10 walks of 1 M points. */
const SCATTER_1M_POINTS = 1_000_000;
const WIDE_WALKS = 10;
const CLUSTERS = 6;

/** A year of days, for the keyboard scenario. */
const DAYS = 365;
const DAY_MS = 86_400_000;

let walks: ChartData | undefined;
let wideWalks: ChartData | undefined;
const scatters = new Map<number, ChartData>();
const loadingScatters = new Map<number, Promise<ChartData>>();

/** One scatter series per cluster (its category), so each takes its own colour token. */
function storeScatter(series: readonly ScatterSeries[]): ChartData {
    performance.mark("poc:ingest:start");
    const data = createChartData();
    series.forEach(({ x, y }, index) => {
        data.set(`cluster-${index + 1}`, { x, y }, { sorted: false });
    });
    performance.measure("poc:ingest", "poc:ingest:start");
    return data;
}

function buildScatter(points: number): ChartData {
    return storeScatter(
        scatterSeries(
            clusteredScatter({ points, clusters: CLUSTERS, seed: 3 }),
            CLUSTERS,
        ),
    );
}

function buildWalks(count: number): ChartData {
    const data = createChartData();
    randomWalk({ points: WALK_POINTS, series: count, seed: 1 }).forEach(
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
        walks ??= buildWalks(3);
        return walks;
    },
    wideWalkIds: Array.from(
        { length: WIDE_WALKS },
        (_, index) => `walk-${index + 1}`,
    ),
    /** 10 random walks of 1 M points (the first three are `walks`' three) */
    wideWalks: (): ChartData => {
        wideWalks ??= buildWalks(WIDE_WALKS);
        return wideWalks;
    },
    dayIds: ["day-1", "day-2"] as const,
    /** the document of the daily series: a UTC time axis and a value axis */
    daysDocument: {
        version: 1,
        axes: [
            { id: "time", dimension: "x", scale: "time", timeZone: "UTC" },
            { id: "value", dimension: "y", scale: "linear", nice: true },
        ],
        series: [
            { id: "day-1", kind: "line", xAxisId: "time", yAxisId: "value" },
            { id: "day-2", kind: "line", xAxisId: "time", yAxisId: "value" },
        ],
    } satisfies ChartDocument as ChartDocument,
    /** two series of one value a day through 2025 (a fresh store per call) */
    days: (): ChartData => {
        const data = createChartData();
        randomWalk({
            points: DAYS,
            series: 2,
            seed: 5,
            start: Date.UTC(2025, 0, 1),
            step: DAY_MS,
        }).forEach((series, index) => {
            data.set(`day-${index + 1}`, series);
        });
        return data;
    },
    scatterPoints: SCATTER_POINTS,
    scatter1mPoints: SCATTER_1M_POINTS,
    clusterIds: Array.from(
        { length: CLUSTERS },
        (_, index) => `cluster-${index + 1}`,
    ),
    /** clustered points (default the 300 k), one series per cluster */
    scatter: (points: number = SCATTER_POINTS): ChartData => {
        let data = scatters.get(points);
        if (!data) {
            data = buildScatter(points);
            scatters.set(points, data);
        }
        return data;
    },
    /**
     * The same clusters made in a worker (`scatter-5m`, `scatter-10m`, as the baseline's): the
     * round trip is measured as `poc:dataset`, the store's ingestion as `poc:ingest`.
     */
    loadScatter: (points: number): Promise<ChartData> => {
        // one promise per volume, kept: React's `use` reads a settled promise without suspending
        let loading = loadingScatters.get(points);
        const known = scatters.get(points);
        if (!loading && known) {
            loading = Promise.resolve(known);
            loadingScatters.set(points, loading);
        }
        if (!loading) {
            performance.mark("poc:dataset:start");
            loading = requestScatter(
                new Worker(new URL("./scatter-worker.ts", import.meta.url), {
                    type: "module",
                }),
                { points, clusters: CLUSTERS, seed: 3 },
            ).then((reply) => {
                performance.measure("poc:dataset", "poc:dataset:start");
                const data = storeScatter(reply.series);
                scatters.set(points, data);
                return data;
            });
            loadingScatters.set(points, loading);
        }
        return loading;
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
