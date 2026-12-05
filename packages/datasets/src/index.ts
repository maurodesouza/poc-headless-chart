// @poc/datasets: seeded, deterministic synthetic data for the scenarios and the benches.
export {
    type CategorySeriesOptions,
    type CategorySet,
    categorySeries,
} from "./categories/category-series.ts";
export { type RandomSource, random } from "./random/random.ts";
export {
    type ClusteredScatterOptions,
    clusteredScatter,
    type ScatterData,
} from "./scatter/clustered-scatter.ts";
export {
    type RandomWalkOptions,
    randomWalk,
    type SeriesData,
} from "./series/random-walk.ts";
