// Q8, the financial family at volume: one million one-minute bars (about ten years of trading
// days) as candlesticks with a volume pane, on an index axis that skips the closed hours. The
// stats layout aggregates the bars per pixel column (the envelope kept: no high or low lost) and
// the canvas marks painter draws them; wheel zoom and drag pan on the bar axis go down to single
// bars. The crosshair, the hovered, selected and focused bars and the text are SVG and the app's.
import {
    type AnnounceFormatter,
    Chart,
    type ChartAnnouncement,
    type ChartData,
    createChartData,
    type HoverTarget,
    type Mark,
} from "@poc/chart-react";
import {
    ChartMarksCanvas,
    type MarkStyle,
    type MarksPainter,
} from "@poc/chart-react/canvas";
import { createStatsLayout } from "@poc/chart-react/stats";
import { ohlcBars } from "@poc/datasets";
import { useCallback, useMemo, useRef } from "react";
import { bottomTick, leftTick } from "../../kit/axis-ticks.tsx";
import { ExposeChart } from "../../kit/expose-chart.tsx";
import { FamilyChart } from "../../kit/family-chart.tsx";
import { usePalette } from "../../kit/use-palette.ts";

const COUNT = Number(
    new URLSearchParams(location.search).get("bars") ?? 1_000_000,
);
const BARS = ohlcBars({ bars: COUNT, seed: 5 });
const PRICE = new Intl.NumberFormat("en", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
});
const VOLUME = new Intl.NumberFormat("en", { notation: "compact" });
const DATE = new Intl.DateTimeFormat("en", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
});
const MINUTE = new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
});
const timeOf = (index: number) =>
    BARS.fields.time[Math.max(0, Math.min(COUNT - 1, Math.round(index)))] ?? 0;

function candleData(): ChartData {
    const data = createChartData();
    data.set("price", BARS);
    return data;
}

const voice: AnnounceFormatter = (announcement: ChartAnnouncement) => {
    switch (announcement.kind) {
        case "focus": {
            const f = announcement.fields;
            return `${MINUTE.format(timeOf(announcement.index))}: open ${PRICE.format(f?.open ?? 0)}, high ${PRICE.format(f?.high ?? 0)}, low ${PRICE.format(f?.low ?? 0)}, close ${PRICE.format(f?.close ?? 0)}, volume ${VOLUME.format(f?.volume ?? 0)}. ${announcement.position} of ${announcement.count}.`;
        }
        case "selection":
            return announcement.size === 0
                ? "Selection cleared."
                : `${announcement.size} selected.`;
        case "viewport":
            return "Zoomed.";
        case "clear":
            return "Left the chart.";
        default:
            return "";
    }
};

const tooltip = (target: HoverTarget) => (
    <span className="tabular-nums">
        <span className="font-medium">
            {MINUTE.format(timeOf(target.index))}
        </span>{" "}
        close {PRICE.format(target.y)}
    </span>
);

const overlayMark = (mark: Mark) =>
    mark.part === "volume" ? null : (
        <Chart.Mark mark={mark} className="fill-none stroke-accent stroke-2" />
    );

export default function Candles1m() {
    const layout = useMemo(() => createStatsLayout({ volumeShare: 0.2 }), []);
    const data = useMemo(candleData, []);
    const palette = usePalette();
    const painterRef = useRef<MarksPainter | null>(null);
    const painter = useCallback(() => {
        const current = painterRef.current;
        return current
            ? { get: () => current.stats(), run: () => current.repaint() }
            : null;
    }, []);
    const markStyle = useMemo(() => {
        const up: MarkStyle = {
            fill: palette.series[2],
            stroke: palette.series[2],
            lineWidth: 1,
        };
        const down: MarkStyle = {
            fill: palette.series[4],
            stroke: palette.series[4],
            lineWidth: 1,
        };
        const volumeUp: MarkStyle = { fill: palette.series[2], opacity: 0.35 };
        const volumeDown: MarkStyle = {
            fill: palette.series[4],
            opacity: 0.35,
        };
        return (mark: Mark): MarkStyle => {
            const rising =
                (mark.fields?.close ?? 0) >= (mark.fields?.open ?? 0);
            if (mark.part === "volume") return rising ? volumeUp : volumeDown;
            return rising ? up : down;
        };
    }, [palette]);
    return (
        <div className="grid gap-4">
            <FamilyChart
                id="candles"
                title={`Candlesticks, ${COUNT.toLocaleString("en")} bars`}
                summary="One-minute bars over about ten years of trading days, with volume. Zoom with the wheel or + and -, pan by dragging or Shift and the arrows."
                label="Price and volume"
                roledescription="candlestick chart"
                document={{
                    version: 1,
                    axes: [
                        {
                            id: "bar",
                            dimension: "x",
                            scale: "linear",
                            minSpan: 20,
                        },
                        { id: "price", dimension: "y", scale: "linear" },
                    ],
                    series: [
                        {
                            id: "price",
                            kind: "candlestick",
                            xAxisId: "bar",
                            yAxisId: "price",
                        },
                    ],
                }}
                data={data}
                layout={layout}
                format={voice}
                tooltip={tooltip}
                height="h-[420px]"
                insets={{ top: 8, bottom: 28, start: 56, end: 12 }}
                zoomAxisId="bar"
                underlay={
                    <ChartMarksCanvas
                        markStyle={markStyle}
                        painterRef={painterRef}
                    />
                }
                table={{
                    caption: "First and last bars",
                    columns: ["Time", "Open", "High", "Low", "Close", "Volume"],
                    rows: [0, COUNT - 1].map((index) => [
                        MINUTE.format(timeOf(index)),
                        PRICE.format(BARS.fields.open[index] ?? 0),
                        PRICE.format(BARS.fields.high[index] ?? 0),
                        PRICE.format(BARS.fields.low[index] ?? 0),
                        PRICE.format(BARS.y[index] ?? 0),
                        VOLUME.format(BARS.fields.volume[index] ?? 0),
                    ]),
                }}
            >
                <Chart.Gridlines axisId="price" lineClassName="stroke-line" />
                <Chart.Axis axisId="bar">
                    {bottomTick((value) => DATE.format(timeOf(value)))}
                </Chart.Axis>
                <Chart.Axis axisId="price">
                    {leftTick((value) => PRICE.format(value))}
                </Chart.Axis>
                <Chart.Marks selected>{overlayMark}</Chart.Marks>
                <Chart.Marks hovered>{overlayMark}</Chart.Marks>
                <Chart.Crosshair>
                    <Chart.CrosshairLine className="stroke-muted [stroke-dasharray:3_3]" />
                </Chart.Crosshair>
                <ExposeChart painter={painter} />
            </FamilyChart>
        </div>
    );
}
