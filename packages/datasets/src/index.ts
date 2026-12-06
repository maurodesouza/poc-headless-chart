// @poc/datasets: seeded, deterministic synthetic data for the scenarios and the benches.
export {
    type CategorySeriesOptions,
    type CategorySet,
    categorySeries,
} from "./categories/category-series.ts";
export { type OhlcBarsData, ohlcBars } from "./finance/ohlc-bars.ts";
export {
    type GeoPointsData,
    type GeoPointsOptions,
    geoPoints,
} from "./geo/geo-points.ts";
export {
    type CountryCollection,
    type CountryFeature,
    type CountryProperties,
    NATURAL_EARTH_VERSION,
    worldCountries,
} from "./geo/world-countries.ts";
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
export { type ScatterSeries, scatterSeries } from "./scatter/scatter-series.ts";
export {
    requestScatter,
    type ScatterReply,
    type ScatterScope,
    type ScatterWorker,
    serveScatter,
} from "./scatter/serve-scatter.ts";
export {
    type Clusters3dOptions,
    clusters3d,
    type Points3d,
    surfaceAt,
    surfaceGrid,
} from "./scene/scene-data.ts";
export {
    type RandomWalkOptions,
    randomWalk,
    type SeriesData,
} from "./series/random-walk.ts";
