// @poc/datasets: seeded, deterministic synthetic data for the scenarios and the benches.
export {
    type CategorySeriesOptions,
    type CategorySet,
    categorySeries,
} from "./categories/category-series.ts";
export { type OhlcBarsData, ohlcBars } from "./finance/ohlc-bars.ts";
export {
    type CommunityGraph,
    type CommunityGraphOptions,
    communityGraph,
} from "./graph/community-graph.ts";
export {
    type FolderTreeOptions,
    folderTree,
    type TreeRow,
} from "./hierarchy/folder-tree.ts";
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
