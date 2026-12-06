// @poc/chart-react: the React adapter (AGENTS.md rule 3). The `Chart.*` parts render SVG over the
// core's view; the hooks give the same state to the app's own elements. The core is re-exported,
// so an app imports one package.
export * from "@poc/chart";
export type { ChartAreaProps } from "./components/chart-area.tsx";
export type { ChartAxisProps } from "./components/chart-axis.tsx";
export type { ChartAxisLineProps } from "./components/chart-axis-line.tsx";
export type {
    ChartAxisTickProps,
    ChartAxisTickState,
} from "./components/chart-axis-tick.tsx";
export type { ChartBarProps, ChartBarState } from "./components/chart-bar.tsx";
export type { ChartBarsProps } from "./components/chart-bars.tsx";
export type {
    ChartBrushProps,
    ChartBrushState,
} from "./components/chart-brush.tsx";
export type {
    ChartCrosshairLineProps,
    ChartCrosshairMarkerProps,
    ChartCrosshairProps,
    ChartCrosshairState,
} from "./components/chart-crosshair.tsx";
export type {
    ChartDataRow,
    ChartDataTableProps,
    ChartDataTableState,
} from "./components/chart-data-table.tsx";
export type {
    ChartFocusIndicatorProps,
    ChartFocusIndicatorState,
} from "./components/chart-focus-indicator.tsx";
export type {
    ChartGridlineState,
    ChartGridlinesProps,
} from "./components/chart-gridlines.tsx";
export type {
    ChartGuideProps,
    ChartGuideState,
} from "./components/chart-guide.tsx";
export type {
    ChartGuidesProps,
    ChartGuidesState,
} from "./components/chart-guides.tsx";
export type {
    ChartLayerProps,
    ChartLayerState,
} from "./components/chart-layer.tsx";
export type {
    ChartLegendProps,
    ChartLegendState,
} from "./components/chart-legend.tsx";
export type { ChartLegendItemProps } from "./components/chart-legend-item.tsx";
export type { ChartLineProps } from "./components/chart-line.tsx";
export type {
    ChartLiveRegionProps,
    ChartLiveRegionState,
} from "./components/chart-live-region.tsx";
export type {
    ChartMarkProps,
    ChartMarkState,
} from "./components/chart-mark.tsx";
export type {
    ChartMarksProps,
    ChartMarksState,
} from "./components/chart-marks.tsx";
export type {
    ChartPlotProps,
    ChartPlotState,
} from "./components/chart-plot.tsx";
export type {
    ChartPointDatum,
    ChartPointProps,
    ChartPointState,
} from "./components/chart-point.tsx";
export type { ChartPointsProps } from "./components/chart-points.tsx";
export type {
    ChartRootProps,
    ChartRootState,
} from "./components/chart-root.tsx";
export type {
    ChartSelectedPointsProps,
    ChartSelectedPointsState,
} from "./components/chart-selected-points.tsx";
export type {
    ChartSeriesLayerState,
    ChartSeriesProps,
} from "./components/chart-series.tsx";
export type {
    ChartTooltipProps,
    ChartTooltipState,
} from "./components/chart-tooltip.tsx";
export type { ChartContextValue } from "./hooks/internal.ts";
export { useChart } from "./hooks/use-chart.ts";
export {
    type AxisEdge,
    type ChartAxisState,
    useChartAxis,
} from "./hooks/use-chart-axis.ts";
export {
    type ChartGesture,
    useChartGesture,
} from "./hooks/use-chart-gesture.ts";
export { useChartHover } from "./hooks/use-chart-hover.ts";
export { useChartLayout } from "./hooks/use-chart-layout.ts";
export {
    type ChartLegendItemState,
    useChartLegendItem,
} from "./hooks/use-chart-legend-item.ts";
export {
    type ChartSeriesState,
    useChartSeries,
} from "./hooks/use-chart-series.ts";
export { useChartView } from "./hooks/use-chart-view.ts";
export * as Chart from "./parts.ts";
export type {
    PartProps,
    RenderedProps,
    RenderProp,
} from "./utils/use-render.ts";
