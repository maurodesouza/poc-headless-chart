// Q4 on SVG: a year of two daily series, reachable by keyboard (one tab stop, arrows between
// points, Down/Up between series, +/- zoom), with a focus ring, a live region whose sentences are
// the app's, a summary, the keymap help and a virtualised data table (docs/plan.md, Q4).
import {
    Chart,
    type ChartAxisState,
    type ChartDocument,
    type ChartPointDatum,
    type SeriesDescriptor,
    type Tick,
} from "@poc/chart-react";
import { useId, useMemo } from "react";
import { announce } from "../../kit/announce/announce.ts";
import { DataTablePanel } from "../../kit/data-table-panel.tsx";
import { dataset } from "../../kit/dataset/dataset.ts";
import { format } from "../../kit/format/format.ts";
import { FrameProbe } from "../../kit/frame-probe.tsx";
import { KeymapHelp } from "../../kit/keymap-help.tsx";

const NAMES: Record<string, string> = { "day-1": "Lisbon", "day-2": "Porto" };
const COLORS: Record<string, string> = {
    "day-1": "text-series-1",
    "day-2": "text-series-2",
};
const nameOf = (seriesId: string) => NAMES[seriesId] ?? seriesId;

const INSETS = { top: 40, bottom: 28, start: 48, end: 16 };

const DOCUMENT: ChartDocument = {
    version: 1,
    axes: [
        { id: "time", dimension: "x", scale: "time", timeZone: "UTC" },
        { id: "value", dimension: "y", scale: "linear", nice: true },
    ],
    series: dataset.dayIds.map((id) => ({
        id,
        kind: "line",
        xAxisId: "time",
        yAxisId: "value",
    })),
};

const VOICE = {
    seriesName: nameOf,
    x: format.day,
    y: format.number,
};
const formatAnnouncement = announce.formatter(VOICE);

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

const legendItem = (series: SeriesDescriptor) => (
    <Chart.LegendItem
        seriesId={series.id}
        className="flex items-center gap-1.5 rounded px-1.5 py-0.5 text-xs hover:bg-soft focus-visible:outline-2 focus-visible:outline-ring data-hidden:text-muted data-hidden:line-through"
    >
        <span
            aria-hidden
            className={`size-2.5 rounded-full bg-current ${COLORS[series.id]}`}
        />
        {nameOf(series.id)}
    </Chart.LegendItem>
);

export default function A11yLine() {
    const data = useMemo(() => dataset.days(), []);
    const summaryId = useId();
    return (
        <div className="flex flex-col gap-3">
            <p id={summaryId} className="text-sm text-muted">
                Daily values for Lisbon and Porto through 2025, 365 points each.
            </p>
            <Chart.Root
                document={DOCUMENT}
                data={data}
                insets={INSETS}
                className="flex flex-col gap-3"
            >
                <div
                    data-testid="chart"
                    className="relative h-[360px] w-full select-none rounded-lg border border-line bg-base"
                >
                    <Chart.Plot
                        aria-label="Daily values, Lisbon and Porto, 2025"
                        aria-roledescription="line chart"
                        aria-describedby={summaryId}
                        className="cursor-crosshair rounded-lg outline-none data-focus-visible:outline-2 data-focus-visible:outline-ring data-panning:cursor-grabbing"
                    >
                        <Chart.Gridlines
                            axisId="value"
                            lineClassName="stroke-line"
                        />
                        <Chart.Series itemClassName={seriesColor}>
                            {drawLine}
                        </Chart.Series>
                        <Chart.Brush className="fill-accent/10 stroke-accent" />
                        <Chart.Axis axisId="time">{timeTick}</Chart.Axis>
                        <Chart.Axis axisId="value">{valueTick}</Chart.Axis>
                        <Chart.SelectedPoints>
                            {selectedPoint}
                        </Chart.SelectedPoints>
                        <Chart.FocusIndicator
                            r={6}
                            data-testid="focus-indicator"
                            className="fill-none stroke-contrast stroke-2"
                        />
                    </Chart.Plot>
                    <Chart.LiveRegion
                        data-testid="live-region"
                        className="sr-only"
                        format={formatAnnouncement}
                    />
                    <Chart.Legend className="absolute end-4 top-2 flex gap-1 rounded-md bg-base/80">
                        {legendItem}
                    </Chart.Legend>
                </div>
                <KeymapHelp />
                <DataTablePanel
                    seriesIds={dataset.dayIds}
                    seriesName={nameOf}
                    xLabel="Day"
                    yLabel="Value"
                    x={format.day}
                    y={format.number}
                />
                <FrameProbe />
            </Chart.Root>
        </div>
    );
}
