// Q2: `line-1m` with the lines on a canvas instead of SVG paths, for a direct SVG-versus-canvas
// comparison on the same 3 × 1 M points (the core's downsampled view is the same; only the
// renderer changes). It also shows the paint function mode: a switch hands the painter the app's
// own `paint` (a glow under each line), with the colours still read from the tokens.
import {
    Chart,
    type ChartAxisState,
    type ChartDocument,
    type HoverTarget,
    type SeriesDescriptor,
    type Tick,
} from "@poc/chart-react";
import {
    type CanvasPainter,
    ChartCanvas,
    type PaintFunction,
} from "@poc/chart-react/canvas";
import { useRef, useState } from "react";
import { dataset } from "../../kit/dataset/dataset.ts";
import { format } from "../../kit/format/format.ts";
import { FrameProbe } from "../../kit/frame-probe.tsx";

const NAMES: Record<string, string> = {
    "walk-1": "Alpha",
    "walk-2": "Beta",
    "walk-3": "Gamma",
};

const COLORS: Record<string, string> = {
    "walk-1": "text-series-1",
    "walk-2": "text-series-2",
    "walk-3": "text-series-3",
};

const INSETS = { top: 40, bottom: 28, start: 56, end: 16 };

const DOCUMENT: ChartDocument = {
    version: 1,
    axes: [
        { id: "time", dimension: "x", scale: "time", timeZone: "UTC" },
        { id: "value", dimension: "y", scale: "linear", nice: true },
    ],
    series: dataset.walkIds.map((id) => ({
        id,
        kind: "line",
        xAxisId: "time",
        yAxisId: "value",
    })),
};

/** The same look as `line-1m`'s SVG lines (`stroke-[1.25]`, the series colours), as tokens. */
const CANVAS_TOKENS = [
    "[--chart-series-walk-1-color:var(--palette-series-1)]",
    "[--chart-series-walk-2-color:var(--palette-series-2)]",
    "[--chart-series-walk-3-color:var(--palette-series-3)]",
    "[--chart-line-width:1.25]",
].join(" ");

/** Paint function mode: a wide, faint stroke under the line, then the line. */
const glow: PaintFunction = (context, mark, state) => {
    const trace = () => {
        context.beginPath();
        let drawing = false;
        for (let i = 0; i < mark.length; i++) {
            const x = mark.points[i * 2] as number;
            const y = mark.points[i * 2 + 1] as number;
            if (Number.isNaN(y)) {
                drawing = false;
                continue;
            }
            if (drawing) context.lineTo(x, y);
            else context.moveTo(x, y);
            drawing = true;
        }
    };
    context.strokeStyle = state.tokens.color;
    context.lineJoin = "round";
    context.globalAlpha = 0.18;
    context.lineWidth = 6;
    trace();
    context.stroke();
    context.globalAlpha = 1;
    context.lineWidth = state.tokens.lineWidth;
    context.stroke();
};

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
        <span className={`font-medium ${COLORS[target.seriesId]}`}>
            {NAMES[target.seriesId]}
        </span>
        <span className="text-muted">{format.instant(target.x)}</span>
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
        {NAMES[series.id]}
    </Chart.LegendItem>
);

export default function Line1mCanvas() {
    const data = dataset.walks();
    const painter = useRef<CanvasPainter | null>(null);
    const [mode, setMode] = useState<"tokens" | "paint">("tokens");
    return (
        <div className="flex flex-col gap-3">
            <div className="flex items-center gap-3 text-sm text-muted">
                <p>
                    {dataset.walkPoints.toLocaleString("en")} points × 3 series,
                    the lines on a canvas.
                </p>
                <button
                    type="button"
                    data-testid="paint-mode"
                    aria-pressed={mode === "paint"}
                    onClick={() =>
                        setMode((current) =>
                            current === "tokens" ? "paint" : "tokens",
                        )
                    }
                    className="ms-auto rounded-md border border-line bg-base px-2 py-1 text-contrast focus-visible:outline-2 focus-visible:outline-ring aria-pressed:bg-soft"
                >
                    Paint function
                </button>
            </div>
            <Chart.Root
                document={DOCUMENT}
                data={data}
                insets={INSETS}
                data-testid="chart"
                className="h-[420px] w-full select-none rounded-lg border border-line bg-base"
            >
                <Chart.Layer>
                    <Chart.Gridlines
                        axisId="value"
                        lineClassName="stroke-line"
                    />
                </Chart.Layer>
                <ChartCanvas
                    className={CANVAS_TOKENS}
                    painterRef={painter}
                    paint={mode === "paint" ? glow : undefined}
                />
                <Chart.Plot className="cursor-crosshair data-panning:cursor-grabbing">
                    <Chart.Brush className="fill-accent/10 stroke-accent" />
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
                <Chart.Legend className="absolute end-4 top-2 flex gap-1 rounded-md bg-base/80">
                    {legendItem}
                </Chart.Legend>
                <FrameProbe painter={painter} />
            </Chart.Root>
        </div>
    );
}
