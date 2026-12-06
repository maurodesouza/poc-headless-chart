// Q6: grouped and stacked bars from the small set, every part styled through Tailwind classes and
// `data-*` (hover, selection, hidden series, the dark theme from the palette roles). Click a bar to
// select it, shift-click to add, click the background to clear.
import {
    type BarRect,
    Chart,
    type ChartDocument,
    type ChartSeriesState,
    type HoverTarget,
    type SeriesDescriptor,
    type SeriesView,
    type Tick,
} from "@poc/chart-react";
import { useState } from "react";
import { dataset } from "../../kit/dataset/dataset.ts";
import { format } from "../../kit/format/format.ts";
import { FrameProbe } from "../../kit/frame-probe.tsx";

const NAMES: Record<string, string> = {
    "product-1": "Core",
    "product-2": "Cloud",
    "product-3": "Support",
};
const COLORS: Record<string, string> = {
    "product-1": "text-series-1",
    "product-2": "text-series-2",
    "product-3": "text-series-3",
};
const MONTH = new Intl.DateTimeFormat("en", {
    month: "short",
    timeZone: "UTC",
});
const INSETS = { top: 40, bottom: 28, start: 44, end: 12 };

function barsDocument(
    categories: readonly string[],
    barMode: "grouped" | "stacked",
): ChartDocument {
    return {
        version: 1,
        axes: [
            { id: "month", dimension: "x", scale: "band", categories, barMode },
            { id: "amount", dimension: "y", scale: "linear", nice: true },
        ],
        series: Object.keys(NAMES).map((id) => ({
            id,
            kind: "bar" as const,
            xAxisId: "month",
            yAxisId: "amount",
        })),
    };
}

const seriesColor = (state: ChartSeriesState) => COLORS[state.seriesId];
const drawBar = (bar: BarRect) => (
    <Chart.Bar
        bar={bar}
        className="fill-current stroke-contrast stroke-0 [fill-opacity:0.8] data-hovered:[fill-opacity:1] data-selected:stroke-2"
    />
);
const drawBars = (_series: SeriesView) => <Chart.Bars>{drawBar}</Chart.Bars>;

const monthTick = (tick: Tick) => (
    <Chart.AxisTick tick={tick}>
        <text y={18} textAnchor="middle" className="fill-muted text-[11px]">
            {MONTH.format(Date.UTC(2025, tick.value, 1))}
        </text>
    </Chart.AxisTick>
);
const amountTick = (tick: Tick) => (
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
const tooltipContent = (target: HoverTarget) => (
    <>
        <span className={`font-medium ${COLORS[target.seriesId]}`}>
            {NAMES[target.seriesId]}
        </span>
        <span>
            {MONTH.format(Date.UTC(2025, target.index, 1))}:{" "}
            <span className="tabular-nums">{format.number(target.y)}</span>
        </span>
    </>
);
const legendItem = (series: SeriesDescriptor) => (
    <Chart.LegendItem
        seriesId={series.id}
        className="flex items-center gap-1.5 rounded px-1.5 py-0.5 text-xs hover:bg-soft focus-visible:outline-2 focus-visible:outline-ring data-hidden:text-muted data-hidden:line-through"
    >
        <span
            aria-hidden
            className={`size-2.5 rounded-sm bg-current ${COLORS[series.id]}`}
        />
        {NAMES[series.id]}
    </Chart.LegendItem>
);

function BarChart(props: { mode: "grouped" | "stacked" }) {
    const [{ data, document }] = useState(() => {
        const months = dataset.months();
        return {
            data: months.data,
            document: barsDocument(months.categories, props.mode),
        };
    });
    return (
        <figure className="flex flex-col gap-2">
            <figcaption className="text-sm font-medium">
                {props.mode === "grouped" ? "Grouped" : "Stacked"}
            </figcaption>
            <Chart.Root
                document={document}
                data={data}
                insets={INSETS}
                data-testid={`bars-${props.mode}`}
                className="h-72 w-full select-none rounded-lg border border-line bg-base"
            >
                <Chart.Plot className="data-hovering:cursor-pointer">
                    <Chart.Gridlines
                        axisId="amount"
                        lineClassName="stroke-line"
                    />
                    <Chart.Series itemClassName={seriesColor}>
                        {drawBars}
                    </Chart.Series>
                    <Chart.Axis axisId="month">
                        <Chart.AxisLine className="stroke-muted" />
                    </Chart.Axis>
                    <Chart.Axis axisId="month">{monthTick}</Chart.Axis>
                    <Chart.Axis axisId="amount">{amountTick}</Chart.Axis>
                </Chart.Plot>
                <Chart.Tooltip className="flex translate-x-3 -translate-y-full flex-col rounded-md border border-line bg-base px-2 py-1 text-xs shadow-md">
                    {tooltipContent}
                </Chart.Tooltip>
                <Chart.Legend className="absolute start-11 top-2 flex gap-1">
                    {legendItem}
                </Chart.Legend>
                {props.mode === "grouped" ? <FrameProbe /> : null}
            </Chart.Root>
        </figure>
    );
}

export default function BarsComposition() {
    return (
        <div className="grid gap-6 xl:grid-cols-2">
            <BarChart mode="grouped" />
            <BarChart mode="stacked" />
        </div>
    );
}
