// Q8, the matrix family: a heatmap of a year of hourly activity (365 × 24 cells, painted on a
// canvas by the marks painter, zoomable by day) and a calendar heatmap of the same year (SVG, a
// cell a day in week columns). Both colour cells by a sequential scale whose tones are the
// theme's `--color-seq-1` ... `-9`. The arrows walk the grid (days across, hours or weekdays
// down); the sentences and tables are the app's.
import {
    type AnnounceFormatter,
    Chart,
    type ChartAnnouncement,
    type ChartData,
    createChartData,
    type HoverTarget,
    type Mark,
} from "@poc/chart-react";
import { ChartMarksCanvas, type MarkStyle } from "@poc/chart-react/canvas";
import { createStatsLayout } from "@poc/chart-react/stats";
import { random } from "@poc/datasets";
import { useMemo } from "react";
import { bottomTick, leftTick } from "../../kit/axis-ticks.tsx";
import { ExposeChart } from "../../kit/expose-chart.tsx";
import { FamilyChart } from "../../kit/family-chart.tsx";
import { usePalette } from "../../kit/use-palette.ts";

const DAY = 86_400_000;
const START = Date.UTC(2026, 0, 1);
const DAYS = 365;
const COUNT = new Intl.NumberFormat("en");
const DATE = new Intl.DateTimeFormat("en", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
});
const MONTH = new Intl.DateTimeFormat("en", {
    month: "short",
    timeZone: "UTC",
});

/** Visits per hour: a daily rhythm, quieter weekends, a slow seasonal swell, noise. */
const HOURLY = (() => {
    const rng = random.create(17);
    const x = new Float64Array(DAYS * 24);
    const y = new Float64Array(DAYS * 24);
    const value = new Float64Array(DAYS * 24);
    for (let day = 0; day < DAYS; day++) {
        const weekday = new Date(START + day * DAY).getUTCDay();
        const weekend = weekday === 0 || weekday === 6 ? 0.5 : 1;
        const season = 1 + 0.3 * Math.sin((day / DAYS) * Math.PI * 2);
        for (let hour = 0; hour < 24; hour++) {
            const i = day * 24 + hour;
            const rhythm =
                Math.exp(-((hour - 14) ** 2) / 18) +
                0.4 * Math.exp(-((hour - 20) ** 2) / 6);
            x[i] = day;
            y[i] = hour;
            value[i] = Math.round(
                Math.max(
                    0,
                    200 * rhythm * weekend * season + rng.normal() * 12,
                ),
            );
        }
    }
    return { x, y, fields: { value } };
})();
const DAILY = (() => {
    const x = Float64Array.from(
        { length: DAYS },
        (_, day) => START + day * DAY,
    );
    const y = Float64Array.from({ length: DAYS }, (_, day) => {
        let sum = 0;
        for (let hour = 0; hour < 24; hour++)
            sum += HOURLY.fields.value[day * 24 + hour] ?? 0;
        return sum;
    });
    return { x, y };
})();

function hourlyData(): ChartData {
    const data = createChartData();
    data.set("visits", HOURLY);
    return data;
}
function dailyData(): ChartData {
    const data = createChartData();
    data.set("days", DAILY);
    return data;
}

const hourlyVoice: AnnounceFormatter = (announcement: ChartAnnouncement) => {
    switch (announcement.kind) {
        case "focus":
            return `${DATE.format(START + announcement.x * DAY)}, ${announcement.y}:00: ${COUNT.format(announcement.fields?.value ?? 0)} visits.`;
        case "selection":
            return announcement.size === 0
                ? "Selection cleared."
                : `${announcement.size} selected.`;
        case "clear":
            return "Left the chart.";
        default:
            return "";
    }
};
const dailyVoice: AnnounceFormatter = (announcement: ChartAnnouncement) => {
    switch (announcement.kind) {
        case "focus":
            return `${DATE.format(announcement.x)}: ${COUNT.format(announcement.y)} visits.`;
        case "selection":
            return announcement.size === 0
                ? "Selection cleared."
                : `${announcement.size} selected.`;
        case "clear":
            return "Left the chart.";
        default:
            return "";
    }
};

const SEQ_FILLS = [
    "fill-seq-1",
    "fill-seq-2",
    "fill-seq-3",
    "fill-seq-4",
    "fill-seq-5",
    "fill-seq-6",
    "fill-seq-7",
    "fill-seq-8",
    "fill-seq-9",
] as const;
const stepOf = (tone: number | undefined) =>
    Math.min(8, Math.max(0, Math.floor((tone ?? 0) * 9)));
const dayMark = (mark: Mark) => (
    <Chart.Mark
        mark={mark}
        className={`${SEQ_FILLS[stepOf(mark.tone)]} data-hovered:stroke-contrast data-selected:stroke-accent data-selected:stroke-2`}
    />
);
const overlayMark = (mark: Mark) => (
    <Chart.Mark mark={mark} className="fill-none stroke-contrast stroke-2" />
);

function MonthLabels() {
    return (
        <Chart.Guides kind="month">
            {(guide) => (
                <text
                    x={guide.x + 2}
                    y={guide.y - 4}
                    className="fill-muted text-[10px]"
                >
                    {MONTH.format(guide.value)}
                </text>
            )}
        </Chart.Guides>
    );
}

export default function HeatmapGallery() {
    const layouts = useMemo(
        () => ({
            hourly: createStatsLayout(),
            daily: createStatsLayout({ curve: "sqrt" }),
        }),
        [],
    );
    const data = useMemo(
        () => ({ hourly: hourlyData(), daily: dailyData() }),
        [],
    );
    const palette = usePalette();
    const markStyle = useMemo(() => {
        const looks: MarkStyle[] = palette.sequential.map((fill) => ({ fill }));
        return (mark: Mark): MarkStyle | null =>
            looks[stepOf(mark.tone)] ?? null;
    }, [palette]);
    return (
        <div className="grid gap-4">
            <FamilyChart
                id="heatmap"
                title="Heatmap"
                summary="Visits per hour over 2026, a cell an hour; zoom by day with the wheel."
                label="Visits per hour"
                roledescription="heatmap"
                document={{
                    version: 1,
                    axes: [
                        {
                            id: "day",
                            dimension: "x",
                            scale: "linear",
                            minSpan: 7,
                        },
                        { id: "hour", dimension: "y", scale: "linear" },
                    ],
                    series: [
                        {
                            id: "visits",
                            kind: "heatmap",
                            xAxisId: "day",
                            yAxisId: "hour",
                        },
                    ],
                }}
                data={data.hourly}
                layout={layouts.hourly}
                format={hourlyVoice}
                tooltip={(target: HoverTarget) =>
                    `${DATE.format(START + target.x * DAY)}, ${HOURLY.y[target.index] ?? 0}:00: ${COUNT.format(target.y)}`
                }
                height="h-[320px]"
                insets={{ top: 8, bottom: 28, start: 40, end: 12 }}
                zoomAxisId="day"
                underlay={<ChartMarksCanvas markStyle={markStyle} />}
                table={{
                    caption: "Visits by month",
                    columns: ["Month", "Visits"],
                    rows: Array.from({ length: 12 }, (_, month) => {
                        let sum = 0;
                        for (let day = 0; day < DAYS; day++) {
                            if (
                                new Date(START + day * DAY).getUTCMonth() ===
                                month
                            )
                                sum += DAILY.y[day] ?? 0;
                        }
                        return [
                            MONTH.format(Date.UTC(2026, month, 1)),
                            COUNT.format(sum),
                        ];
                    }),
                }}
            >
                <Chart.Axis axisId="day">
                    {bottomTick((value) =>
                        Number.isInteger(value)
                            ? DATE.format(START + value * DAY)
                            : "",
                    )}
                </Chart.Axis>
                <Chart.Axis axisId="hour">
                    {leftTick((value) =>
                        Number.isInteger(value) ? `${value}:00` : "",
                    )}
                </Chart.Axis>
                <Chart.Marks selected>{overlayMark}</Chart.Marks>
                <Chart.Marks hovered>{overlayMark}</Chart.Marks>
                <ExposeChart />
            </FamilyChart>
            <FamilyChart
                id="calendar"
                title="Calendar heatmap"
                summary="Visits per day over 2026, a column a week, Monday on top."
                label="Visits per day"
                roledescription="calendar heatmap"
                document={{
                    version: 1,
                    axes: [],
                    series: [{ id: "days", kind: "calendar" }],
                }}
                data={data.daily}
                layout={layouts.daily}
                format={dailyVoice}
                tooltip={(target: HoverTarget) =>
                    `${DATE.format(target.x)}: ${COUNT.format(target.y)}`
                }
                height="h-[180px]"
                insets={{ top: 18, bottom: 4, start: 4, end: 4 }}
                table={{
                    caption: "Visits per day",
                    columns: ["Day", "Visits"],
                    rows: Array.from(DAILY.x, (time, day) => [
                        DATE.format(time),
                        COUNT.format(DAILY.y[day] ?? 0),
                    ]),
                }}
            >
                <Chart.Marks>{dayMark}</Chart.Marks>
                <MonthLabels />
            </FamilyChart>
        </div>
    );
}
