// @poc/chart: the renderer-agnostic, framework-free chart core (AGENTS.md rules 1 and 2).

export type { SeriesData } from "./data/series-data.ts";
export { downsampleLttb } from "./downsample/downsample-lttb.ts";
export { downsampleMinMax } from "./downsample/downsample-min-max.ts";
export type {
    Downsampled,
    DownsampleOptions,
} from "./downsample/downsampled.ts";
export { lowerBound, visibleRange } from "./downsample/visible-range.ts";
export { areaPath } from "./geometry/area-path.ts";
export {
    type BarRect,
    type BarRectsOptions,
    type BarSeries,
    barRects,
} from "./geometry/bar-rects.ts";
export { type Direction, inlineRange } from "./geometry/inline-range.ts";
export { linePath } from "./geometry/line-path.ts";
export { type PixelMap, projectPoints } from "./geometry/project-points.ts";
export {
    createSpatialIndex,
    type IndexedSeries,
    type SpatialIndex,
    type SpatialIndexOptions,
} from "./hit/create-spatial-index.ts";
export type { Hit } from "./hit/hit.ts";
export { nearestByX } from "./hit/nearest-by-x.ts";
export {
    type BandScale,
    type BandScaleOptions,
    createBandScale,
} from "./scale/create-band-scale.ts";
export {
    createLinearScale,
    type LinearScale,
    type LinearScaleOptions,
    niceLinearDomain,
} from "./scale/create-linear-scale.ts";
export {
    createTimeScale,
    type TimeScale,
    type TimeScaleOptions,
} from "./scale/create-time-scale.ts";
export type { Range } from "./scale/range.ts";
export { linearTickStep, linearTicks } from "./tick/linear-ticks.ts";
export {
    type TimeInterval,
    type TimeTicks,
    type TimeUnit,
    timeIntervalBounds,
    timeTickInterval,
    timeTicks,
} from "./tick/time-ticks.ts";
export { LOCAL_TIME_ZONE } from "./time-zone/resolve-time-zone.ts";
