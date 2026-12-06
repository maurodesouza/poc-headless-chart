// The scatter chart of Q2 and Q7: clustered points on a canvas, styled in token mode (CSS custom
// properties on the canvas, from the palette roles), under an SVG layer for the axes, brush,
// crosshair, tooltip and the selected points. Wheel zoom, drag pan, shift-drag brush, hover, click
// and shift-click selection; the theme switch repaints the canvas from the new tokens
// (docs/plan.md, Q2). Shared by `scatter-300k`, `scatter-1m` and Q7's other volumes, which draw
// the same points with the WebGL painter (`scatter-5m`, `scatter-10m` on a hardware GPU: `kit/gpu`)
// or in a worker (`scatter-1m-worker`); the overlay is the same SVG layer in every case.
import {
    Chart,
    type ChartDocument,
    type ChartPointDatum,
    type HoverTarget,
    type SeriesDescriptor,
    type Tick,
} from "@poc/chart-react";
import { ChartCanvas } from "@poc/chart-react/canvas";
import { ChartWebgl } from "@poc/chart-react/webgl";
import { ChartWorkerCanvas } from "@poc/chart-react/worker";
import { use, useRef } from "react";
import { announce } from "../../kit/announce/announce.ts";
import { dataset } from "../../kit/dataset/dataset.ts";
import { format } from "../../kit/format/format.ts";
import { FrameProbe } from "../../kit/frame-probe.tsx";
import { gpu } from "../../kit/gpu/gpu.ts";
import type { ProbedPainter } from "../../kit/probe.ts";

const NAMES = ["North", "East", "South", "West", "Centre", "Edge"];
const COLORS = [
    "text-series-1",
    "text-series-2",
    "text-series-3",
    "text-series-4",
    "text-series-5",
    "text-series-6",
];
const nameOf = (seriesId: string) =>
    NAMES[Number(seriesId.split("-")[1]) - 1] ?? seriesId;
const colorOf = (seriesId: string) =>
    COLORS[Number(seriesId.split("-")[1]) - 1] ?? "";

const formatAnnouncement = announce.formatter({
    seriesName: nameOf,
    x: format.number,
    y: format.number,
});

const INSETS = { top: 40, bottom: 28, start: 48, end: 16 };

const DOCUMENT: ChartDocument = {
    version: 1,
    axes: [
        { id: "x", dimension: "x", scale: "linear", nice: true },
        { id: "y", dimension: "y", scale: "linear", nice: true },
    ],
    series: dataset.clusterIds.map((id) => ({
        id,
        kind: "scatter",
        xAxisId: "x",
        yAxisId: "y",
    })),
};

/**
 * Token mode: the canvas' look as CSS custom properties, set by classes like any part's style.
 * Each cluster takes a palette colour; points are 2 px squares; while a selection exists, the
 * clusters with no selected point fade.
 */
const CANVAS_TOKENS = [
    "[--chart-series-cluster-1-color:var(--palette-series-1)]",
    "[--chart-series-cluster-2-color:var(--palette-series-2)]",
    "[--chart-series-cluster-3-color:var(--palette-series-3)]",
    "[--chart-series-cluster-4-color:var(--palette-series-4)]",
    "[--chart-series-cluster-5-color:var(--palette-series-5)]",
    "[--chart-series-cluster-6-color:var(--palette-series-6)]",
    "[--chart-point-size:2]",
    "[--chart-unselected-opacity:0.25]",
].join(" ");

const xTick = (tick: Tick) => (
    <Chart.AxisTick tick={tick}>
        <line y2={5} className="stroke-line" />
        <text y={18} textAnchor="middle" className="fill-muted text-[11px]">
            {format.number(tick.value)}
        </text>
    </Chart.AxisTick>
);

const yTick = (tick: Tick) => (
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
        r={5}
        className={`fill-none stroke-current stroke-2 ${colorOf(point.seriesId)}`}
    />
);

const tooltipContent = (target: HoverTarget) => (
    <>
        <span className={`font-medium ${colorOf(target.seriesId)}`}>
            {nameOf(target.seriesId)}
        </span>
        <span className="tabular-nums">
            {format.number(target.x)}, {format.number(target.y)}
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
            className={`size-2.5 rounded-full bg-current ${colorOf(series.id)}`}
        />
        {nameOf(series.id)}
    </Chart.LegendItem>
);

/** From this volume the page makes its data in a worker. */
const BIG_POINTS = 5_000_000;

/** The page's worker of the worker painter. */
const startWorker = () =>
    new Worker(new URL("../../kit/paint-worker.ts", import.meta.url), {
        type: "module",
    });

const DRAWN_ON = {
    canvas: "drawn on a canvas",
    webgl: "drawn with WebGL",
    worker: "drawn on a canvas by a worker",
} as const;

type Renderer = keyof typeof DRAWN_ON;

/** `?renderer=canvas|webgl|worker` in the URL, for the perf harness' "which renderer when". */
function rendererOf(search: string): Renderer | undefined {
    const value = new URLSearchParams(search).get("renderer");
    return value === "canvas" || value === "webgl" || value === "worker"
        ? value
        : undefined;
}

/**
 * `?progressive=<points>|off` in the URL: from how many points the canvas paints progressively
 * (its default otherwise), so a test reaches that path on a small page.
 */
function progressiveOf(search: string): number | false | undefined {
    const value = new URLSearchParams(search).get("progressive");
    if (value === "off") return false;
    const points = Number(value);
    return value !== null && Number.isFinite(points) ? points : undefined;
}

export function ScatterChart(props: {
    points: number;
    /**
     * the painter of the points; by default WebGL for a big scatter on a hardware GPU and the
     * canvas otherwise (`kit/gpu`); the URL may choose another
     */
    renderer?: Renderer;
}) {
    const renderer =
        rendererOf(window.location.search) ??
        props.renderer ??
        gpu.scatterRenderer(props.points);
    // 5 M and more: made in a worker (the app's cost, not the chart's), as the baseline's; the
    // chart mounts when the data is there (the scenario suspends until then)
    const data =
        props.points >= BIG_POINTS
            ? use(dataset.loadScatter(props.points))
            : dataset.scatter(props.points);
    const painter = useRef<ProbedPainter | null>(null);
    const keep = (value: ProbedPainter | null) => {
        painter.current = value;
    };
    return (
        <div className="flex flex-col gap-3">
            <p className="text-sm text-muted">
                {props.points.toLocaleString("en")} points in six clusters,{" "}
                {DRAWN_ON[renderer]}. Wheel to zoom, drag to pan, shift-drag to
                brush, click to select (shift-click adds), double-click to
                reset. Tab to the chart for the keyboard.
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
                    <Chart.Gridlines axisId="y" lineClassName="stroke-line" />
                    <Chart.Gridlines axisId="x" lineClassName="stroke-line" />
                </Chart.Layer>
                {renderer === "webgl" ? (
                    <ChartWebgl className={CANVAS_TOKENS} painterRef={keep} />
                ) : renderer === "worker" ? (
                    <ChartWorkerCanvas
                        className={CANVAS_TOKENS}
                        painterRef={keep}
                        worker={startWorker}
                    />
                ) : (
                    <ChartCanvas
                        className={CANVAS_TOKENS}
                        painterRef={keep}
                        progressive={progressiveOf(window.location.search)}
                    />
                )}
                <Chart.Plot
                    aria-label="Six clusters of points"
                    aria-roledescription="scatter plot"
                    className="cursor-crosshair outline-none data-focus-visible:outline-2 data-focus-visible:outline-ring data-panning:cursor-grabbing"
                >
                    <Chart.Brush className="fill-accent/10 stroke-accent" />
                    <Chart.Axis axisId="x">{xTick}</Chart.Axis>
                    <Chart.Axis axisId="y">{yTick}</Chart.Axis>
                    <Chart.SelectedPoints>{selectedPoint}</Chart.SelectedPoints>
                    <Chart.Crosshair>
                        <Chart.CrosshairMarker
                            r={5}
                            className="fill-none stroke-contrast stroke-2"
                        />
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
                <Chart.LiveRegion
                    className="sr-only"
                    format={formatAnnouncement}
                />
                <FrameProbe painter={painter} />
            </Chart.Root>
        </div>
    );
}
