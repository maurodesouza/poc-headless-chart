// Q5: brushing the time chart (Shift+drag) filters a plain HTML table and a bar chart beside it.
// The table knows only the model API's shape (month-table.tsx); the bar chart is a second chart
// whose data store the app rewrites from the brush, through `subscribe` on the first model.
import {
    type BarRect,
    type Brush,
    Chart,
    type ChartDocument,
    type ChartState,
    createChartData,
    createChartModel,
    dataExtentOf,
    type Tick,
} from "@poc/chart-react";
import { useEffect, useState } from "react";
import { dataset } from "../../kit/dataset/dataset.ts";
import { DaysChart } from "../../kit/days-chart.tsx";
import { format } from "../../kit/format/format.ts";
import { type MonthRow, MonthTable } from "./month-table.tsx";

const MONTHS = Array.from({ length: 12 }, (_, month) =>
    new Intl.DateTimeFormat("en", { month: "short", timeZone: "UTC" }).format(
        Date.UTC(2025, month, 1),
    ),
);

const BAR_DOCUMENT: ChartDocument = {
    version: 1,
    axes: [
        { id: "month", dimension: "x", scale: "band", categories: MONTHS },
        { id: "mean", dimension: "y", scale: "linear", nice: true },
    ],
    series: [{ id: "mean", kind: "bar", xAxisId: "month", yAxisId: "mean" }],
};

/** The mean of Lisbon's values per month, inside the brush (all of them without one). */
function monthlyMeans(
    data: ReturnType<typeof dataset.days>,
    brush: Brush | null,
): { sums: Float64Array; counts: Float64Array } {
    const sums = new Float64Array(12);
    const counts = new Float64Array(12);
    const stored = data.get("day-1");
    if (!stored) return { sums, counts };
    const [start, end] = brush?.range ?? [
        Number.NEGATIVE_INFINITY,
        Number.POSITIVE_INFINITY,
    ];
    for (let i = 0; i < stored.length; i++) {
        const x = stored.x[i] as number;
        if (x < start || x > end) continue;
        const month = new Date(x).getUTCMonth();
        sums[month] = (sums[month] as number) + (stored.y[i] as number);
        counts[month] = (counts[month] as number) + 1;
    }
    return { sums, counts };
}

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
const monthTick = (tick: Tick) => (
    <Chart.AxisTick tick={tick}>
        <text y={16} textAnchor="middle" className="fill-muted text-[11px]">
            {MONTHS[tick.value]}
        </text>
    </Chart.AxisTick>
);

const drawBar = (bar: BarRect) => (
    <Chart.Bar bar={bar} className="fill-current" />
);
const drawBars = () => <Chart.Bars>{drawBar}</Chart.Bars>;

export default function CrossFilter() {
    const [data] = useState(() => dataset.days());
    const [model] = useState(() =>
        createChartModel(dataset.daysDocument, {
            extentOf: dataExtentOf(data),
        }),
    );
    const [bars] = useState(() => createChartData());

    // the bar chart's data follows the brush (every step: a brush is cheap to aggregate)
    useEffect(() => {
        const x = new Float64Array(12).map((_, month) => month);
        const write = (brush: Brush | null) => {
            const { sums, counts } = monthlyMeans(data, brush);
            bars.set("mean", {
                x,
                y: sums.map((sum, month) =>
                    (counts[month] as number) > 0
                        ? sum / (counts[month] as number)
                        : 0,
                ),
            });
        };
        write(model.get("brush"));
        return model.subscribe((event) => {
            if (event.before.brush !== event.after.brush)
                write(event.after.brush);
        });
    }, [model, data, bars]);
    const [barModel] = useState(() =>
        createChartModel(BAR_DOCUMENT, { extentOf: dataExtentOf(bars) }),
    );

    const rowsOf = (state: ChartState): readonly MonthRow[] => {
        const { sums, counts } = monthlyMeans(data, state.brush);
        return MONTHS.flatMap((month, index) =>
            (counts[index] as number) > 0
                ? [
                      {
                          month,
                          days: counts[index] as number,
                          mean: format.number(
                              (sums[index] as number) /
                                  (counts[index] as number),
                          ),
                      },
                  ]
                : [],
        );
    };

    return (
        <div className="flex flex-col gap-3">
            <p className="text-sm text-muted">
                Shift+drag on the chart to brush a period: the table and the
                bars show Lisbon's months inside it. Escape (on the chart)
                clears it.
            </p>
            <DaysChart
                model={model}
                data={data}
                label="Daily values, brush to filter"
            />
            <div className="grid gap-3 md:grid-cols-2">
                <MonthTable source={model} rowsOf={rowsOf} />
                <Chart.Root
                    model={barModel}
                    data={bars}
                    insets={{ top: 8, bottom: 24, start: 40, end: 8 }}
                    data-testid="bar-chart"
                    className="h-[220px] rounded-lg border border-line bg-base"
                >
                    <Chart.Plot
                        aria-label="Lisbon's monthly mean inside the brush"
                        aria-roledescription="bar chart"
                    >
                        <Chart.Gridlines
                            axisId="mean"
                            lineClassName="stroke-line"
                        />
                        <Chart.Series itemClassName="text-series-1">
                            {drawBars}
                        </Chart.Series>
                        <Chart.Axis axisId="month">{monthTick}</Chart.Axis>
                        <Chart.Axis axisId="mean">{valueTick}</Chart.Axis>
                    </Chart.Plot>
                </Chart.Root>
            </div>
        </div>
    );
}
