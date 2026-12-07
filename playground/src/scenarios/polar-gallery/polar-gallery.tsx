// Q8, the polar family: pie, donut (with a centre slot), radar, gauge, polar bars and a rose
// (Nightingale), each placed by `createPolarLayout` through the polar coordinate system, drawn
// with `Chart.Marks` and `Chart.Guides`, styled with Tailwind and data-*, and walked by keyboard
// (arrows: points, Down/Up: series). The text (labels, sentences, tables) is the app's.
import {
    type AnnounceFormatter,
    Chart,
    type ChartAnnouncement,
    type ChartData,
    type ChartDocument,
    createChartData,
    type Guide,
    type HoverTarget,
    type Mark,
    useChart,
    useChartLayout,
} from "@poc/chart-react";
import { createPolarLayout } from "@poc/chart-react/polar";
import { useMemo, useSyncExternalStore } from "react";
import { FamilyChart, fillOf, strokeOf } from "../../kit/family-chart.tsx";

const NUMBER = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
const PERCENT = new Intl.NumberFormat("en", {
    style: "percent",
    maximumFractionDigits: 1,
});

const BROWSERS = ["Chromium", "Safari", "Firefox", "Edge", "Other"];
const BROWSER_SHARE = [64.2, 18.6, 6.4, 5.3, 5.5];
const TEAMS = ["Speed", "Power", "Range", "Defence", "Stamina", "Skill"];
const TEAM_A = [80, 62, 74, 55, 90, 70];
const TEAM_B = [55, 88, 60, 82, 64, 76];
const MONTHS = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
];
const RAIN = [98, 76, 64, 58, 41, 20, 8, 10, 32, 79, 112, 120];
const WIND_N = [12, 9, 14, 10, 8, 6, 5, 6, 9, 11, 13, 15];
const WIND_S = [6, 8, 7, 9, 10, 12, 14, 13, 9, 7, 6, 5];
const SERIES_NAMES: Record<string, string> = {
    share: "Browser share",
    team: "Team A",
    rival: "Team B",
    load: "Server load",
    north: "North wind",
    south: "South wind",
    rain: "Rainfall",
};

function single(id: string, values: readonly number[]): ChartData {
    const data = createChartData();
    data.set(id, {
        x: Float64Array.from(values, (_, index) => index),
        y: Float64Array.from(values),
    });
    return data;
}

function several(entries: Record<string, readonly number[]>): ChartData {
    const data = createChartData();
    for (const [id, values] of Object.entries(entries)) {
        data.set(id, {
            x: Float64Array.from(values, (_, index) => index),
            y: Float64Array.from(values),
        });
    }
    return data;
}

const doc = (
    kind: "pie" | "radar" | "gauge" | "polar-bar",
    ids: readonly string[],
): ChartDocument => ({
    version: 1,
    axes: [],
    series: ids.map((id) => ({ id, kind })),
});

/** The app's sentences: a category's name, its value, and the share a pie or gauge gives. */
function voice(
    categories: readonly string[],
    unit: (value: number) => string,
): AnnounceFormatter {
    return (announcement: ChartAnnouncement) => {
        switch (announcement.kind) {
            case "focus": {
                const share = announcement.fields?.share;
                return `${SERIES_NAMES[announcement.seriesId] ?? announcement.seriesId}, ${categories[announcement.index] ?? ""}: ${unit(announcement.y)}${share !== undefined ? `, ${PERCENT.format(share)}` : ""}. ${announcement.position} of ${announcement.count}${announcement.selected ? ", selected" : ""}.`;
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
}

const tooltipOf =
    (categories: readonly string[], unit: (value: number) => string) =>
    (target: HoverTarget) => (
        <>
            <span className="font-medium">
                {categories[target.index] ?? ""}
            </span>{" "}
            {unit(target.y)}
        </>
    );

const sliceMark = (mark: Mark) => (
    <Chart.Mark
        mark={mark}
        className={`${fillOf(mark.index)} stroke-base stroke-2 transition-[fill-opacity] [fill-opacity:0.85] data-hovered:[fill-opacity:1] data-selected:stroke-contrast`}
    />
);
const seriesMark = (mark: Mark) => (
    <Chart.Mark
        mark={mark}
        className={`${mark.seriesId === "rival" || mark.seriesId === "south" ? fillOf(1) : fillOf(0)} stroke-base stroke-1 [fill-opacity:0.8] data-hovered:[fill-opacity:1] data-selected:stroke-contrast data-selected:stroke-2`}
    />
);
const roseMark = (mark: Mark) => (
    <Chart.Mark
        mark={mark}
        className="fill-series-6 stroke-base stroke-1 [fill-opacity:0.75] data-hovered:[fill-opacity:1] data-selected:stroke-contrast data-selected:stroke-2"
    />
);
const radarArea = (guide: Guide) => (
    <Chart.Guide
        guide={guide}
        className={`${fillOf(guide.index)} ${strokeOf(guide.index)} stroke-2 [fill-opacity:0.15]`}
    />
);
const gridGuide = (guide: Guide) => (
    <Chart.Guide guide={guide} className="fill-none stroke-line" />
);
const bandGuide = (guide: Guide) => (
    <Chart.Guide
        guide={guide}
        className={
            ["fill-series-3", "fill-series-2", "fill-series-5"][guide.index] +
            " [fill-opacity:0.25]"
        }
    />
);

/** Labels at the spokes' ends: the app's text, placed from the guides. */
function SpokeLabels(props: { names: readonly string[] }) {
    const layout = useChartLayout();
    return (
        <g aria-hidden>
            {layout?.guides
                .filter((guide) => guide.kind === "spoke")
                .map((guide) => (
                    <text
                        key={guide.index}
                        x={guide.x}
                        y={guide.y}
                        dy="0.32em"
                        textAnchor={
                            Math.abs(guide.x - layout.frame.cx) < 4
                                ? "middle"
                                : guide.x > layout.frame.cx
                                  ? "start"
                                  : "end"
                        }
                        className="fill-muted text-[10px]"
                    >
                        {props.names[guide.value] ?? ""}
                    </text>
                ))}
        </g>
    );
}

function TickLabels() {
    const layout = useChartLayout();
    return (
        <g aria-hidden>
            {layout?.guides
                .filter((guide) => guide.kind === "tick")
                .map((guide) => (
                    <text
                        key={guide.index}
                        x={guide.x}
                        y={guide.y}
                        dy="0.32em"
                        textAnchor="middle"
                        className="fill-muted text-[10px]"
                    >
                        {NUMBER.format(guide.value)}
                    </text>
                ))}
        </g>
    );
}

/** The donut's centre slot: the focused (or hovered) slice, else the total. */
function DonutCentre() {
    const layout = useChartLayout();
    const { model, data } = useChart();
    const focused = useSyncExternalStore(model.subscribe, () =>
        model.get("focused-point"),
    );
    if (!layout) return null;
    const values = data.get("share")?.y ?? new Float64Array();
    const total = values.reduce((sum, value) => sum + value, 0);
    const label = focused ? BROWSERS[focused.index] : "All browsers";
    const value = focused ? (values[focused.index] ?? 0) : total;
    return (
        <div
            aria-hidden="true"
            className="pointer-events-none absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center text-center"
            style={{ left: layout.frame.cx, top: layout.frame.cy }}
        >
            <span className="text-xl font-semibold tabular-nums">
                {NUMBER.format(value)}%
            </span>
            <span className="text-xs text-muted">{label}</span>
        </div>
    );
}

function ExplodeButton() {
    const { model } = useChart();
    return (
        <button
            type="button"
            data-testid="explode"
            onClick={() => {
                const point =
                    model.get("focused-point") ?? model.get("selection")[0];
                if (point) model.run("slice.explode", point);
            }}
            className="self-start rounded border border-line px-2 py-1 text-xs hover:bg-soft"
        >
            Pull the focused slice out
        </button>
    );
}

const percentUnit = (value: number) => `${NUMBER.format(value)}%`;
const mmUnit = (value: number) => `${NUMBER.format(value)} mm`;
const pointsUnit = (value: number) => NUMBER.format(value);
const knotsUnit = (value: number) => `${NUMBER.format(value)} kn`;

export default function PolarGallery() {
    const layouts = useMemo(
        () => ({
            pie: createPolarLayout({ padAngle: 0.01 }),
            donut: createPolarLayout({ innerRadius: 0.6, padAngle: 0.02 }),
            radar: createPolarLayout({ max: 100, rings: 5, margin: 40 }),
            gauge: createPolarLayout({ bands: [60, 85, 100], margin: 16 }),
            bars: createPolarLayout({
                innerRadius: 0.15,
                padAngle: 0.04,
                margin: 28,
            }),
            rose: createPolarLayout({
                radiusScale: "sqrt",
                padAngle: 0.02,
                margin: 28,
            }),
        }),
        [],
    );
    const data = useMemo(
        () => ({
            pie: single("share", BROWSER_SHARE),
            donut: single("share", BROWSER_SHARE),
            radar: several({ team: TEAM_A, rival: TEAM_B }),
            gauge: single("load", [72]),
            bars: several({ north: WIND_N, south: WIND_S }),
            rose: single("rain", RAIN),
        }),
        [],
    );
    const shareTable = {
        caption: "Browser share",
        columns: ["Browser", "Share"],
        rows: BROWSERS.map((name, index) => [
            name,
            percentUnit(BROWSER_SHARE[index] ?? 0),
        ]),
    };
    return (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <FamilyChart
                probe
                id="pie"
                title="Pie"
                summary="Browser share, five slices."
                label="Browser share"
                roledescription="pie chart"
                document={doc("pie", ["share"])}
                data={data.pie}
                layout={layouts.pie}
                format={voice(BROWSERS, percentUnit)}
                tooltip={tooltipOf(BROWSERS, percentUnit)}
                table={shareTable}
                controls={<ExplodeButton />}
            >
                <Chart.Marks>{sliceMark}</Chart.Marks>
            </FamilyChart>
            <FamilyChart
                id="donut"
                title="Donut"
                summary="The same share with a hole; its centre shows the focused slice."
                label="Browser share, donut"
                roledescription="donut chart"
                document={doc("pie", ["share"])}
                data={data.donut}
                layout={layouts.donut}
                format={voice(BROWSERS, percentUnit)}
                tooltip={tooltipOf(BROWSERS, percentUnit)}
                table={shareTable}
                overlay={<DonutCentre />}
            >
                <Chart.Marks>{sliceMark}</Chart.Marks>
            </FamilyChart>
            <FamilyChart
                id="radar"
                title="Radar"
                summary="Two teams rated on six skills, out of 100."
                label="Team ratings"
                roledescription="radar chart"
                document={doc("radar", ["team", "rival"])}
                data={data.radar}
                layout={layouts.radar}
                format={voice(TEAMS, pointsUnit)}
                tooltip={tooltipOf(TEAMS, pointsUnit)}
                table={{
                    caption: "Team ratings",
                    columns: ["Skill", "Team A", "Team B"],
                    rows: TEAMS.map((name, index) => [
                        name,
                        TEAM_A[index] ?? 0,
                        TEAM_B[index] ?? 0,
                    ]),
                }}
            >
                <Chart.Guides kind="ring">{gridGuide}</Chart.Guides>
                <Chart.Guides kind="spoke">{gridGuide}</Chart.Guides>
                <Chart.Guides kind="area">{radarArea}</Chart.Guides>
                <Chart.Marks>{seriesMark}</Chart.Marks>
                <SpokeLabels names={TEAMS} />
            </FamilyChart>
            <FamilyChart
                id="gauge"
                title="Gauge"
                summary="Server load against its normal, high and critical bands."
                label="Server load"
                roledescription="gauge"
                document={doc("gauge", ["load"])}
                data={data.gauge}
                layout={layouts.gauge}
                format={voice(["now"], percentUnit)}
                tooltip={tooltipOf(["Load"], percentUnit)}
                table={{
                    caption: "Server load",
                    columns: ["Measure", "Value"],
                    rows: [["Load", percentUnit(72)]],
                }}
            >
                <Chart.Guides kind="band">{bandGuide}</Chart.Guides>
                <Chart.Guides kind="tick">{gridGuide}</Chart.Guides>
                <Chart.Marks>
                    {(mark: Mark) => (
                        <Chart.Mark
                            mark={mark}
                            className="fill-series-1 [fill-opacity:0.9] data-selected:stroke-contrast data-selected:stroke-2"
                        />
                    )}
                </Chart.Marks>
                <Chart.Guides kind="needle">
                    {(guide: Guide) => (
                        <Chart.Guide
                            guide={guide}
                            className="stroke-contrast stroke-[3] [stroke-linecap:round]"
                        />
                    )}
                </Chart.Guides>
                <TickLabels />
            </FamilyChart>
            <FamilyChart
                id="polar-bars"
                title="Polar bars"
                summary="Wind by month, north and south stacked."
                label="Wind by month"
                roledescription="polar bar chart"
                document={doc("polar-bar", ["north", "south"])}
                data={data.bars}
                layout={layouts.bars}
                format={voice(MONTHS, knotsUnit)}
                tooltip={tooltipOf(MONTHS, knotsUnit)}
                table={{
                    caption: "Wind by month",
                    columns: ["Month", "North", "South"],
                    rows: MONTHS.map((name, index) => [
                        name,
                        WIND_N[index] ?? 0,
                        WIND_S[index] ?? 0,
                    ]),
                }}
            >
                <Chart.Guides kind="ring">{gridGuide}</Chart.Guides>
                <Chart.Marks>{seriesMark}</Chart.Marks>
                <SpokeLabels names={MONTHS} />
            </FamilyChart>
            <FamilyChart
                id="rose"
                title="Rose (Nightingale)"
                summary="Rainfall by month; each petal's area follows its value."
                label="Rainfall by month"
                roledescription="rose chart"
                document={doc("polar-bar", ["rain"])}
                data={data.rose}
                layout={layouts.rose}
                format={voice(MONTHS, mmUnit)}
                tooltip={tooltipOf(MONTHS, mmUnit)}
                table={{
                    caption: "Rainfall by month",
                    columns: ["Month", "Rainfall"],
                    rows: MONTHS.map((name, index) => [
                        name,
                        mmUnit(RAIN[index] ?? 0),
                    ]),
                }}
            >
                <Chart.Guides kind="ring">{gridGuide}</Chart.Guides>
                <Chart.Marks>{roseMark}</Chart.Marks>
                <SpokeLabels names={MONTHS} />
            </FamilyChart>
        </div>
    );
}
