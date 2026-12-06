// @poc/chart/stats: the statistical, financial and matrix families (Q8), an opt-in entry like
// `@poc/chart/polar` (decisions 41, 44): histogram, box plot, violin, candlestick, OHLC with a
// volume pane, heatmap and calendar heatmap, placed on the cartesian axes by one layout. The
// transforms that shape their data (`binValues`, `summarizeQuartiles`, `estimateDensity`,
// `downsampleOhlc`) and the log and sequential scales are in the main entry. The main entry
// never imports this one (tests/stats/entry.test.ts).
export {
    createStatsLayout,
    type StatsLayoutOptions,
} from "./stats/create-stats-layout.ts";
