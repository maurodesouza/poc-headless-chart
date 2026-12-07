// The small line chart the model API scenarios share: a year of two daily series, zoom, pan,
// brush (Shift+drag), click to select, a legend, the keyboard. The scenarios differ in what the
// app does around its model, not in the chart.
import {
    Chart,
    type ChartAxisState,
    type ChartData,
    type ChartModel,
    type ChartPointDatum,
    type HoverTarget,
    type SeriesDescriptor,
    type Tick,
} from "@poc/chart-react";
import type { ReactNode } from "react";
import { format } from "./format/format.ts";
import { FrameProbe } from "./frame-probe.tsx";

export const DAY_NAMES: Record<string, string> = {
    "day-1": "Lisbon",
    "day-2": "Porto",
};
const COLORS: Record<string, string> = {
    "day-1": "text-series-1",
    "day-2": "text-series-2",
};
const INSETS = { top: 36, bottom: 28, start: 48, end: 16 };

const seriesColor = (state: { seriesId: string }) => COLORS[state.seriesId];
const drawLine = () => (
    <Chart.Line className="fill-none stroke-current stroke-[1.5]" />
);
const timeTick = (tick: Tick, axis: ChartAxisState) => (
    <Chart.AxisTick tick={tick}>
        <line y2={5} className="stroke-line" />
        <text y={18} textAnchor="middle" className="fill-muted text-[11px]">
            {format.tick(tick.value, axis.interval)}
        </text>
    </Chart.AxisTick>
);
const valueTick = (tick: Tick) => (
    <Chart.AxisTick tick={tick}>
        <text
            x={-8}
            dy="0.32em"
            textAnchor="end"
            className="fill-muted text-[11px]"
        >
            {format.number(tick.value)}
        </text>
    </Chart.AxisTick>
);
const selectedPoint = (point: ChartPointDatum) => (
    <Chart.Point
        point={point}
        r={4}
        className={`fill-current ${COLORS[point.seriesId]}`}
    />
);
const tooltipContent = (target: HoverTarget) => (
    <>
        <span className={`font-medium ${COLORS[target.seriesId]}`}>
            {DAY_NAMES[target.seriesId]}
        </span>
        <span className="text-muted">{format.day(target.x)}</span>
        <span className="tabular-nums">{format.number(target.y)}</span>
    </>
);
const legendItem = (series: SeriesDescriptor) => (
    <Chart.LegendItem
        seriesId={series.id}
        className="flex items-center gap-1.5 rounded px-1.5 py-0.5 text-xs hover:bg-soft focus-visible:outline-2 focus-visible:outline-ring data-hidden:text-muted data-hidden:line-through"
    >
        <span
            aria-hidden
            className={`size-2.5 rounded-full bg-current ${COLORS[series.id]}`}
        />
        {DAY_NAMES[series.id]}
    </Chart.LegendItem>
);

export function DaysChart(props: {
    model: ChartModel;
    data: ChartData;
    label: string;
    testId?: string;
    className?: string;
    children?: ReactNode;
}) {
    return (
        <Chart.Root
            model={props.model}
            data={props.data}
            insets={INSETS}
            data-testid={props.testId ?? "chart"}
            className={`w-full select-none rounded-lg border border-line bg-base ${props.className ?? "h-[300px]"}`}
        >
            <Chart.Plot
                aria-label={props.label}
                aria-roledescription="line chart"
                className="cursor-crosshair rounded-lg outline-none data-focus-visible:outline-2 data-focus-visible:outline-ring data-panning:cursor-grabbing"
            >
                <Chart.Gridlines axisId="value" lineClassName="stroke-line" />
                <Chart.Series itemClassName={seriesColor}>
                    {drawLine}
                </Chart.Series>
                <Chart.Brush className="fill-accent/10 stroke-accent" />
                <Chart.Axis axisId="time">{timeTick}</Chart.Axis>
                <Chart.Axis axisId="value">{valueTick}</Chart.Axis>
                <Chart.SelectedPoints>{selectedPoint}</Chart.SelectedPoints>
                <Chart.Crosshair>
                    <Chart.CrosshairLine className="stroke-muted [stroke-dasharray:3_3]" />
                    <Chart.CrosshairMarker className="fill-base stroke-contrast stroke-2" />
                </Chart.Crosshair>
                <Chart.FocusIndicator
                    r={6}
                    className="fill-none stroke-contrast stroke-2"
                />
            </Chart.Plot>
            <Chart.Tooltip
                data-testid="tooltip"
                className={(state) =>
                    `flex min-w-28 flex-col gap-0.5 rounded-md border border-line bg-base px-2 py-1 text-xs shadow-md ${
                        state.side === "left"
                            ? "-translate-x-[calc(100%+12px)]"
                            : "translate-x-3"
                    } -translate-y-1/2`
                }
            >
                {tooltipContent}
            </Chart.Tooltip>
            <Chart.Legend className="absolute end-4 top-2 flex gap-1 rounded-md bg-base/80">
                {legendItem}
            </Chart.Legend>
            {props.children}
            {/* the perf harness' frame probe: one DaysChart per page */}
            <FrameProbe />
        </Chart.Root>
    );
}
