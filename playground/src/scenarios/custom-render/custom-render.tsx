// Q6: the Q1 line chart re-composed by the app: value ticks drawn as pills, time ticks marking
// month starts, a dashed series chosen from the part's state, the tooltip's element replaced with
// `render`, a legend built on the `useChartLegendItem` hook, and a readout outside the plot fed by
// `useChartHover`. No reach into `engine.adapter`, no DOM query, no cosmetic inline style.
import {
    Chart,
    type ChartAxisState,
    type ChartDocument,
    type ChartSeriesState,
    type ChartTooltipState,
    type HoverTarget,
    type RenderedProps,
    type Tick,
    useChartHover,
    useChartLegendItem,
} from "@poc/chart-react";
import { dataset } from "../../kit/dataset/dataset.ts";
import { format } from "../../kit/format/format.ts";
import { FrameProbe } from "../../kit/frame-probe.tsx";

const NAMES: Record<string, string> = {
    "walk-1": "Measured",
    "walk-2": "Forecast",
};
const COLORS: Record<string, string> = {
    "walk-1": "text-series-1",
    "walk-2": "text-series-2",
};

const DOCUMENT: ChartDocument = {
    version: 1,
    axes: [
        { id: "time", dimension: "x", scale: "time", timeZone: "UTC" },
        { id: "value", dimension: "y", scale: "linear", nice: true },
    ],
    series: [
        { id: "walk-1", kind: "line", xAxisId: "time", yAxisId: "value" },
        { id: "walk-2", kind: "line", xAxisId: "time", yAxisId: "value" },
    ],
};
const INSETS = { top: 16, bottom: 32, start: 64, end: 16 };

/** The forecast series is dashed: a choice made from the part's state. */
const lineClass = (state: ChartSeriesState) =>
    `fill-none stroke-current stroke-[1.5] data-selected:stroke-[2.5] ${
        state.seriesId === "walk-2" ? "[stroke-dasharray:6_4]" : ""
    }`;
const seriesColor = (state: ChartSeriesState) => COLORS[state.seriesId];
const drawLine = () => <Chart.Line className={lineClass} />;

const MONTH_START = new Intl.DateTimeFormat("en", {
    day: "numeric",
    timeZone: "UTC",
});

/** Time ticks: a tall mark and a bold label on the first of a month. */
const timeTick = (tick: Tick, axis: ChartAxisState) => {
    const monthStart = MONTH_START.format(tick.value) === "1";
    return (
        <Chart.AxisTick
            tick={tick}
            data-month-start={monthStart ? "" : undefined}
            className="group"
        >
            <line y2={monthStart ? 10 : 5} className="stroke-muted" />
            <text
                y={monthStart ? 24 : 20}
                textAnchor="middle"
                className="fill-muted text-[11px] group-data-month-start:fill-contrast group-data-month-start:font-semibold"
            >
                {format.tick(tick.value, axis.interval)}
            </text>
        </Chart.AxisTick>
    );
};

/** Value ticks as pills on the start edge. */
const valueTick = (tick: Tick) => (
    <Chart.AxisTick tick={tick}>
        <rect
            x={-58}
            y={-9}
            width={50}
            height={18}
            rx={9}
            className="fill-soft stroke-line"
        />
        <text
            x={-33}
            dy="0.32em"
            textAnchor="middle"
            className="fill-contrast text-[10px] tabular-nums"
        >
            {format.compact(tick.value)}
        </text>
    </Chart.AxisTick>
);

/** The tooltip's element replaced: an `aside` with the app's layout. */
const tooltipElement = (props: RenderedProps, state: ChartTooltipState) => (
    <aside
        {...props}
        className={`${props.className ?? ""} ${state.side === "left" ? "-translate-x-[calc(100%+16px)]" : "translate-x-4"}`}
    />
);
const tooltipContent = (target: HoverTarget) => (
    <>
        <strong className={COLORS[target.seriesId]}>
            {NAMES[target.seriesId]}
        </strong>
        <span className="tabular-nums">{format.number(target.y)}</span>
    </>
);

/** A legend entry built on the hook: the app's own element and markup. */
function LegendSwitch(props: { seriesId: string }) {
    const { state, props: own } = useChartLegendItem(props.seriesId);
    return (
        <button
            {...own}
            type="button"
            className="group flex items-center gap-2 rounded-full border border-line px-3 py-1 text-xs focus-visible:outline-2 focus-visible:outline-ring data-hidden:text-muted"
        >
            <span
                aria-hidden
                className={`h-0.5 w-5 bg-current ${COLORS[props.seriesId]} ${props.seriesId === "walk-2" ? "[mask:repeating-linear-gradient(90deg,#000_0_6px,transparent_6px_10px)]" : ""}`}
            />
            {NAMES[props.seriesId]}
            <span className="text-muted">{state.hidden ? "off" : "on"}</span>
        </button>
    );
}

/** A readout outside the plot, fed by the hover hook. */
function Readout() {
    const hover = useChartHover();
    const target = hover?.target;
    return (
        <output data-testid="readout" className="block h-5 text-sm text-muted">
            {target
                ? `${NAMES[target.seriesId]} at ${format.instant(target.x)}: ${format.number(target.y)}`
                : "Hover the chart"}
        </output>
    );
}

export default function CustomRender() {
    return (
        <Chart.Root
            document={DOCUMENT}
            data={dataset.walks()}
            insets={INSETS}
            data-testid="chart"
            className="flex flex-col gap-3"
        >
            <div className="flex gap-2">
                <LegendSwitch seriesId="walk-1" />
                <LegendSwitch seriesId="walk-2" />
            </div>
            <Readout />
            <div className="relative h-[380px] w-full select-none rounded-xl bg-soft">
                <Chart.Plot>
                    <Chart.Gridlines
                        axisId="time"
                        lineClassName="stroke-line [stroke-dasharray:2_4]"
                    />
                    <Chart.Series itemClassName={seriesColor}>
                        {drawLine}
                    </Chart.Series>
                    <Chart.Axis axisId="time">{timeTick}</Chart.Axis>
                    <Chart.Axis axisId="value">{valueTick}</Chart.Axis>
                    <Chart.Crosshair>
                        <Chart.CrosshairLine className="stroke-accent" />
                        <Chart.CrosshairLine
                            dimension="y"
                            className="stroke-accent/40"
                        />
                        <Chart.CrosshairMarker className="fill-accent" />
                    </Chart.Crosshair>
                </Chart.Plot>
                <Chart.Tooltip
                    render={tooltipElement}
                    className="flex -translate-y-1/2 items-baseline gap-2 rounded-full bg-contrast px-3 py-1 text-xs text-base"
                >
                    {tooltipContent}
                </Chart.Tooltip>
            </div>
            <FrameProbe />
        </Chart.Root>
    );
}
