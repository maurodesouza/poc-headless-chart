// @poc/chart: the renderer-agnostic, framework-free chart core (AGENTS.md rules 1 and 2).

export { batch } from "./commands/batch.ts";
export { brushClear, brushSet } from "./commands/brush.ts";
export { COMMANDS } from "./commands/catalogue.ts";
export type {
    CommandEnvelope,
    CommandError,
    CommandErrorCode,
    CommandMap,
    CommandName,
    CommandResult,
    Empty,
    PayloadOf,
    ResultOf,
    SelectionPayload,
    SelectionResult,
    ViewportResult,
    ViewportZoomPayload,
} from "./commands/command-types.ts";
export type { CommandDefinition } from "./commands/define-command.ts";
export { pointBlur, pointFocus } from "./commands/point.ts";
export {
    selectionAdd,
    selectionClear,
    selectionSet,
} from "./commands/selection.ts";
export { seriesHide, seriesShow, seriesToggle } from "./commands/series.ts";
export {
    viewportPan,
    viewportReset,
    viewportZoom,
} from "./commands/viewport.ts";
export { cartesianTransform } from "./coord/cartesian-transform.ts";
export type { CoordinateSystem } from "./coord/coordinate-system.ts";
export { createCartesian } from "./coord/create-cartesian.ts";
export {
    type AxisTransform,
    affineTransform,
    identityTransform,
    isStraight,
    relativeTransform,
    sameTransform,
    scaleAxisTransform,
    scaleTransform,
    sizeFactor,
    type ViewTransform,
} from "./coord/view-transform.ts";
export {
    type ChartData,
    createChartData,
    type SetOptions,
    type StoredSeries,
} from "./data/create-chart-data.ts";
export { dataExtentOf } from "./data/data-extent-of.ts";
export type { SeriesData } from "./data/series-data.ts";
export {
    type DensityGrid,
    type DensityRegion,
    type DensitySeries,
    densityGrid,
} from "./density/density-grid.ts";
export { downsampleLttb } from "./downsample/downsample-lttb.ts";
export { downsampleMinMax } from "./downsample/downsample-min-max.ts";
export type {
    Downsampled,
    DownsampleOptions,
} from "./downsample/downsampled.ts";
export {
    createMinMaxIndex,
    MIN_MAX_BLOCK,
    type MinMaxIndex,
} from "./downsample/min-max-index.ts";
export { lowerBound, visibleRange } from "./downsample/visible-range.ts";
export {
    type ChartEngine,
    type ChartEngineOptions,
    createChartEngine,
    type EngineActionMap,
    type EngineAdapter,
    type EngineGetMap,
    type EngineIsKey,
} from "./engine/chart-engine.ts";
export { type ChartHost, hostOf, type Size } from "./engine/chart-host.ts";
export type {
    AxisScale,
    AxisView,
    ChartView,
    EngineChange,
    FocusTarget,
    Hover,
    HoverTarget,
    Insets,
    PlotRect,
    SeriesView,
    Tick,
    ViewStats,
} from "./engine/engine-types.ts";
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
    type BufferIndex,
    type BufferIndexOptions,
    type BufferMarkRef,
    createBufferIndex,
} from "./hit/create-buffer-index.ts";
export {
    createScatterIndex,
    type IndexScale,
    type ScatterIndex,
} from "./hit/create-scatter-index.ts";
export {
    createSpatialIndex,
    type IndexedSeries,
    type SpatialIndex,
    type SpatialIndexOptions,
} from "./hit/create-spatial-index.ts";
export type { Hit } from "./hit/hit.ts";
export { nearestByX } from "./hit/nearest-by-x.ts";
export {
    type AnnouncedChange,
    type AnnounceFormatter,
    type ChartAnnouncement,
    KEYBOARD_META,
} from "./keyboard/announcement.ts";
export {
    actionFor,
    type KeyAction,
    type KeymapEntry,
    keymapFor,
    keymapOf,
} from "./keyboard/keymap.ts";
export { navigateGroups } from "./keyboard/navigate-groups.ts";
export type {
    BufferLayout,
    ChartLayout,
    LayoutGestureContext,
    LayoutInput,
    LayoutKeyContext,
    LayoutPress,
} from "./marks/chart-layout.ts";
export {
    type BufferView,
    type BufferViewOptions,
    createBufferView,
    isBufferView,
} from "./marks/create-buffer-view.ts";
export {
    createLayoutView,
    type LayoutView,
    type LayoutViewOptions,
} from "./marks/create-layout-view.ts";
export {
    createMarkBuffersBuilder,
    type MarkBuffersBuilder,
    type MarkExtras,
    type MarkShapeWriter,
    marksToBuffers,
} from "./marks/create-mark-buffers-builder.ts";
export type {
    Guide,
    LayoutFrame,
    Mark,
    MarkShape,
} from "./marks/mark.ts";
export {
    type ArcRun,
    type BoxRun,
    type CandleRun,
    type CircleRun,
    type Column,
    columnAt,
    emptyMarkBuffers,
    indexAt,
    type MarkBuffers,
    type MarkKind,
    type MarkRun,
    type PolygonRun,
    type PolylineRun,
    type RectRun,
    type RibbonRun,
    runOffsets,
} from "./marks/mark-buffers.ts";
export {
    angleOf,
    inRings,
    inSweep,
    shapeBounds,
    shapeDistance,
} from "./marks/mark-hit.ts";
export { markPath } from "./marks/mark-path.ts";
export {
    createMarkCursor,
    type MarkCursor,
    materializeMark,
    shapeAt,
} from "./marks/materialize-mark.ts";
export type {
    ChartGetKey,
    ChartGetMap,
    ChartIsKey,
    ChartIsMap,
    CommandInfo,
} from "./model/chart-queries.ts";
export type {
    AxisDescriptor,
    Brush,
    Camera,
    CartesianSeriesKind,
    ChartDocument,
    ChartState,
    LayoutSeriesKind,
    PinnedNode,
    PointRef,
    ScaleKind,
    SeriesDescriptor,
    SeriesKind,
    Viewport,
} from "./model/chart-types.ts";
export {
    type ChartModel,
    type ChartModelOptions,
    type CommandContext,
    type CommandEvent,
    createChartModel,
    type Middleware,
    type RunOptions,
    veto,
} from "./model/create-chart-model.ts";
export {
    CARTESIAN_SERIES_KINDS,
    isCartesianKind,
    LAYOUT_SERIES_KINDS,
} from "./model/series-kinds.ts";
export { ChartValidationError, validateChart } from "./model/validate-chart.ts";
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
    createLogScale,
    type LogScale,
    type LogScaleOptions,
} from "./scale/create-log-scale.ts";
export {
    createSequentialScale,
    type SequentialScale,
    type SequentialScaleOptions,
} from "./scale/create-sequential-scale.ts";
export {
    createTimeScale,
    type TimeScale,
    type TimeScaleOptions,
} from "./scale/create-time-scale.ts";
export type { Range } from "./scale/range.ts";
export {
    brushSchema,
    cameraSchema,
    chartSchema,
    pinnedNodeSchema,
    pointRefSchema,
    rangeSchema,
    viewportSchema,
} from "./schema/chart-schema.ts";
export type { FromSchema } from "./schema/from-schema.ts";
export type { JsonSchema, ValidationIssue } from "./schema/json-schema.ts";
export { validateSchema } from "./schema/validate-schema.ts";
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
export {
    type BinOptions,
    type Bins,
    binValues,
} from "./transform/bin-values.ts";
export { downsampleOhlc, type OhlcBars } from "./transform/downsample-ohlc.ts";
export {
    type DensityCurve,
    type DensityOptions,
    estimateDensity,
} from "./transform/estimate-density.ts";
export {
    type QuartileSummary,
    quantileSorted,
    summarizeQuartiles,
} from "./transform/summarize-quartiles.ts";
