// Q8, the statistical family: a histogram (the app bins with `binValues`), a box plot (quartiles,
// Tukey whiskers and outliers) and a violin (kernel density) of the same five groups, placed on
// the cartesian axes by `createStatsLayout` and drawn with `Chart.Marks`. The keyboard walks
// the bars; on boxes and violins it walks the groups, Down enters a group's outliers. The text
// (axis labels, sentences, tables) is the app's.
import {
    type AnnounceFormatter,
    binValues,
    Chart,
    type ChartAnnouncement,
    type ChartData,
    type ChartDocument,
    createChartData,
    type HoverTarget,
    type Mark,
} from "@poc/chart-react";
import { createStatsLayout } from "@poc/chart-react/stats";
import { random } from "@poc/datasets";
import { useMemo } from "react";
import { bottomTick, leftTick } from "../../kit/axis-ticks.tsx";
import { FamilyChart, fillOf, strokeOf } from "../../kit/family-chart.tsx";

const NUMBER = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
const GROUPS = ["North", "East", "South", "West", "Central"];
const INSETS = { top: 12, bottom: 28, start: 44, end: 12 };

/** Response times (ms) per region: log-normal-ish, with a few slow outliers. */
const SAMPLES = GROUPS.map((_, group) => {
    const rng = random.create(31 + group);
    return Float64Array.from({ length: 300 }, (_, i) => {
        const base = 120 + group * 25 + rng.normal() * (20 + group * 4);
        return i % 97 === 0 ? base + 220 : Math.max(5, base);
    });
});
const ALL = Float64Array.from(SAMPLES.flatMap((sample) => Array.from(sample)));
const BINS = binValues(ALL, { count: 24 });

const histogramDocument: ChartDocument = {
    version: 1,
    axes: [
        { id: "ms", dimension: "x", scale: "linear" },
        { id: "count", dimension: "y", scale: "linear", nice: true },
    ],
    series: [
        { id: "hist", kind: "histogram", xAxisId: "ms", yAxisId: "count" },
    ],
};
const groupDocument = (kind: "box" | "violin"): ChartDocument => ({
    version: 1,
    axes: [
        { id: "region", dimension: "x", scale: "linear" },
        { id: "ms", dimension: "y", scale: "linear", nice: true },
    ],
    series: GROUPS.map((_, index) => ({
        id: `g${index}`,
        kind,
        xAxisId: "region",
        yAxisId: "ms",
    })),
});

function histogramData(): ChartData {
    const data = createChartData();
    data.set("hist", BINS);
    return data;
}
function groupData(): ChartData {
    const data = createChartData();
    SAMPLES.forEach((sample, index) => {
        data.set(`g${index}`, {
            x: new Float64Array(sample.length).fill(index),
            y: sample,
        });
    });
    return data;
}

const ms = (value: number) => `${NUMBER.format(value)} ms`;
const groupOf = (seriesId: string) =>
    GROUPS[Number(seriesId.slice(1))] ?? seriesId;

const histogramVoice: AnnounceFormatter = (announcement: ChartAnnouncement) => {
    switch (announcement.kind) {
        case "focus":
            return `${ms(announcement.x)} to ${ms(BINS.fields.x1[announcement.index] ?? 0)}: ${announcement.y} requests. ${announcement.position} of ${announcement.count}${announcement.selected ? ", selected" : ""}.`;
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

const groupVoice: AnnounceFormatter = (announcement: ChartAnnouncement) => {
    switch (announcement.kind) {
        case "focus": {
            const f = announcement.fields;
            if (f?.median !== undefined) {
                return `${groupOf(announcement.seriesId)}: median ${ms(f.median)}, quartiles ${ms(f.q1 ?? 0)} to ${ms(f.q3 ?? 0)}, whiskers ${ms(f.low ?? 0)} to ${ms(f.high ?? 0)}, ${f.outliers ?? 0} outliers. ${announcement.position} of ${announcement.count}.`;
            }
            return `${groupOf(announcement.seriesId)} outlier: ${ms(announcement.y)}.`;
        }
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

const histogramTooltip = (target: HoverTarget) => (
    <>
        <span className="font-medium">
            {ms(target.x)} to {ms(BINS.fields.x1[target.index] ?? 0)}
        </span>{" "}
        {target.y} requests
    </>
);
const groupTooltip = (target: HoverTarget) => (
    <>
        <span className="font-medium">{groupOf(target.seriesId)}</span>{" "}
        {ms(target.y)}
    </>
);

const barMark = (mark: Mark) => (
    <Chart.Mark
        mark={mark}
        className="fill-series-1 [fill-opacity:0.8] data-hovered:[fill-opacity:1] data-selected:fill-accent"
    />
);
const groupMark = (mark: Mark) => {
    const index = Number(mark.seriesId.slice(1));
    return mark.part === "outlier" ? (
        <Chart.Mark
            mark={mark}
            className={`${fillOf(index)} data-hovered:stroke-contrast data-selected:stroke-contrast`}
        />
    ) : (
        <Chart.Mark
            mark={mark}
            className={`${fillOf(index)} ${strokeOf(index)} stroke-[1.5] [fill-opacity:0.25] data-hovered:[fill-opacity:0.45] data-selected:stroke-contrast data-selected:stroke-2`}
        />
    );
};
const regionLabel = (value: number) =>
    Number.isInteger(value) ? (GROUPS[value] ?? "") : "";

export default function StatsGallery() {
    const layouts = useMemo(
        () => ({
            histogram: createStatsLayout(),
            box: createStatsLayout(),
            violin: createStatsLayout(),
        }),
        [],
    );
    const data = useMemo(
        () => ({
            histogram: histogramData(),
            box: groupData(),
            violin: groupData(),
        }),
        [],
    );
    const groupTable = {
        caption: "Response times by region",
        columns: ["Region", "Requests", "Mean"],
        rows: GROUPS.map((name, index) => {
            const sample = SAMPLES[index] ?? new Float64Array();
            return [
                name,
                sample.length,
                ms(sample.reduce((a, b) => a + b, 0) / sample.length),
            ];
        }),
    };
    return (
        <div className="grid gap-4 xl:grid-cols-3">
            <FamilyChart
                probe
                id="histogram"
                title="Histogram"
                summary="Response times of 1 500 requests, binned on round thresholds."
                label="Response time distribution"
                roledescription="histogram"
                document={histogramDocument}
                data={data.histogram}
                layout={layouts.histogram}
                format={histogramVoice}
                tooltip={histogramTooltip}
                insets={INSETS}
                zoomAxisId="ms"
                table={{
                    caption: "Requests by response time",
                    columns: ["From", "To", "Requests"],
                    rows: Array.from(BINS.x, (x, index) => [
                        ms(x),
                        ms(BINS.fields.x1[index] ?? 0),
                        BINS.y[index] ?? 0,
                    ]),
                }}
            >
                <Chart.Gridlines axisId="count" lineClassName="stroke-line" />
                <Chart.Marks>{barMark}</Chart.Marks>
                <Chart.Axis axisId="ms">
                    {bottomTick((value) => NUMBER.format(value))}
                </Chart.Axis>
                <Chart.Axis axisId="count">
                    {leftTick((value) => NUMBER.format(value))}
                </Chart.Axis>
            </FamilyChart>
            {(["box", "violin"] as const).map((kind) => (
                <FamilyChart
                    key={kind}
                    id={kind}
                    title={kind === "box" ? "Box plot" : "Violin"}
                    summary="Response times by region; Down enters a region's outliers."
                    label="Response times by region"
                    roledescription={
                        kind === "box" ? "box plot" : "violin plot"
                    }
                    document={groupDocument(kind)}
                    data={data[kind]}
                    layout={layouts[kind]}
                    format={groupVoice}
                    tooltip={groupTooltip}
                    insets={INSETS}
                    table={groupTable}
                >
                    <Chart.Gridlines axisId="ms" lineClassName="stroke-line" />
                    {kind === "violin" ? (
                        <Chart.Guides kind="median">
                            {(guide) => (
                                <Chart.Guide
                                    guide={guide}
                                    className="stroke-contrast stroke-2"
                                />
                            )}
                        </Chart.Guides>
                    ) : null}
                    <Chart.Marks>{groupMark}</Chart.Marks>
                    <Chart.Axis axisId="region">
                        {bottomTick(regionLabel)}
                    </Chart.Axis>
                    <Chart.Axis axisId="ms">
                        {leftTick((value) => NUMBER.format(value))}
                    </Chart.Axis>
                </FamilyChart>
            ))}
        </div>
    );
}
