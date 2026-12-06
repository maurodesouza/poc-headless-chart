// Q7's stress case for lines: 10 random walks of 1 M points (10 M points) on a time axis, wheel
// zoom, drag pan, crosshair and tooltip. The renderer comes from the URL: SVG paths (the default,
// `?renderer=svg`) or the canvas (`?renderer=canvas`); both draw the core's min-max downsampled
// view. The palette has six series colours: walks 7 to 10 take colours 1 to 4 again.
import {
    Chart,
    type ChartAxisState,
    type ChartDocument,
    type ChartSeriesState,
    type HoverTarget,
    type Tick,
} from "@poc/chart-react";
import { type CanvasPainter, ChartCanvas } from "@poc/chart-react/canvas";
import { useRef } from "react";
import { dataset } from "../../kit/dataset/dataset.ts";
import { format } from "../../kit/format/format.ts";
import { FrameProbe } from "../../kit/frame-probe.tsx";

const INSETS = { top: 40, bottom: 28, start: 56, end: 16 };

const paletteIndex = (seriesId: string) =>
    ((Number(seriesId.split("-")[1]) - 1) % 6) + 1;
const nameOf = (seriesId: string) => `Walk ${seriesId.split("-")[1]}`;

const DOCUMENT: ChartDocument = {
    version: 1,
    axes: [
        { id: "time", dimension: "x", scale: "time", timeZone: "UTC" },
        { id: "value", dimension: "y", scale: "linear", nice: true },
    ],
    series: dataset.wideWalkIds.map((id) => ({
        id,
        kind: "line",
        xAxisId: "time",
        yAxisId: "value",
    })),
};

/** The canvas' tokens: each walk's palette colour, the SVG lines' width. */
const CANVAS_TOKENS = [
    ...dataset.wideWalkIds.map(
        (id) =>
            `[--chart-series-${id}-color:var(--palette-series-${paletteIndex(id)})]`,
    ),
    "[--chart-line-width:1.25]",
].join(" ");

const SERIES_COLORS = [
    "text-series-1",
    "text-series-2",
    "text-series-3",
    "text-series-4",
    "text-series-5",
    "text-series-6",
];
const colorOf = (seriesId: string) =>
    SERIES_COLORS[paletteIndex(seriesId) - 1] ?? "";
const seriesColor = (state: ChartSeriesState) => colorOf(state.seriesId);
const drawLine = () => (
    <Chart.Line className="fill-none stroke-current stroke-[1.25]" />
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
            {format.compact(tick.value)}
        </text>
    </Chart.AxisTick>
);

const tooltipContent = (target: HoverTarget) => (
    <>
        <span className={`font-medium ${colorOf(target.seriesId)}`}>
            {nameOf(target.seriesId)}
        </span>
        <span className="text-muted">{format.instant(target.x)}</span>
        <span className="tabular-nums">{format.number(target.y)}</span>
    </>
);

function rendererOf(search: string): "svg" | "canvas" {
    return new URLSearchParams(search).get("renderer") === "canvas"
        ? "canvas"
        : "svg";
}

export default function Line10m() {
    const data = dataset.wideWalks();
    const painter = useRef<CanvasPainter | null>(null);
    const renderer = rendererOf(window.location.search);
    return (
        <div className="flex flex-col gap-3">
            <p className="text-sm text-muted">
                {dataset.walkPoints.toLocaleString("en")} points × 10 series,
                drawn in {renderer === "canvas" ? "a canvas" : "SVG"} (
                <a
                    className="underline"
                    href={`?renderer=${renderer === "canvas" ? "svg" : "canvas"}`}
                >
                    switch
                </a>
                ). Wheel to zoom, drag to pan.
            </p>
            <Chart.Root
                document={DOCUMENT}
                data={data}
                insets={INSETS}
                data-testid="chart"
                data-renderer={renderer}
                className="h-[420px] w-full select-none rounded-lg border border-line bg-base"
            >
                <Chart.Layer>
                    <Chart.Gridlines
                        axisId="value"
                        lineClassName="stroke-line"
                    />
                </Chart.Layer>
                {renderer === "canvas" ? (
                    <ChartCanvas
                        className={CANVAS_TOKENS}
                        painterRef={painter}
                    />
                ) : null}
                <Chart.Plot
                    aria-label="Ten random walks, one value a minute"
                    aria-roledescription="line chart"
                    className="cursor-crosshair outline-none data-focus-visible:outline-2 data-focus-visible:outline-ring data-panning:cursor-grabbing"
                >
                    {renderer === "svg" ? (
                        <Chart.Series itemClassName={seriesColor}>
                            {drawLine}
                        </Chart.Series>
                    ) : null}
                    <Chart.Axis axisId="time">{timeTick}</Chart.Axis>
                    <Chart.Axis axisId="value">{valueTick}</Chart.Axis>
                    <Chart.Crosshair>
                        <Chart.CrosshairLine className="stroke-muted [stroke-dasharray:3_3]" />
                        <Chart.CrosshairMarker className="fill-base stroke-contrast stroke-2" />
                    </Chart.Crosshair>
                </Chart.Plot>
                <Chart.Tooltip
                    data-testid="tooltip"
                    className={(state) =>
                        `flex min-w-36 flex-col gap-0.5 rounded-md border border-line bg-base px-2 py-1 text-xs shadow-md ${
                            state.side === "left"
                                ? "-translate-x-[calc(100%+12px)]"
                                : "translate-x-3"
                        } -translate-y-1/2`
                    }
                >
                    {tooltipContent}
                </Chart.Tooltip>
                <FrameProbe painter={painter} />
            </Chart.Root>
        </div>
    );
}
