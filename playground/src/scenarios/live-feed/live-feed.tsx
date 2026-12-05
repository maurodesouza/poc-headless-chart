// Q5, the data outside the model: a million-point walk that grows by 100 points every 100 ms.
// The values live in preallocated buffers; each tick writes the new points and hands the store
// views of the filled part (`subarray`, no copy). When the buffers are full, the oldest points
// are dropped (a block at a time), which shifts every index: the app, which knows by how much,
// remaps the selection and the focused point through one batch (docs/decisions.md). The view,
// the hover and the keyboard follow the data through the store's revisions.
import {
    type AnnounceFormatter,
    Chart,
    type ChartAxisState,
    type ChartDocument,
    type ChartModel,
    type ChartPointDatum,
    createChartData,
    createChartModel,
    dataExtentOf,
    type HoverTarget,
    type PointRef,
    type Tick,
    useChart,
} from "@poc/chart-react";
import { randomWalk } from "@poc/datasets";
import { useEffect, useRef, useState } from "react";
import { announce } from "../../kit/announce/announce.ts";
import { format } from "../../kit/format/format.ts";
import { FrameProbe } from "../../kit/frame-probe.tsx";

const WINDOW = 1_000_000;
/** room for the ticks between two drops */
const SLACK = 2_000;
const CAPACITY = WINDOW + SLACK;
const TICK_MS = 100;
const PER_TICK = 100;
const MINUTE = 60_000;
const FEED_META = { source: "feed" } as const;

const DOCUMENT: ChartDocument = {
    version: 1,
    axes: [
        { id: "time", dimension: "x", scale: "time", timeZone: "UTC" },
        { id: "value", dimension: "y", scale: "linear", nice: true },
    ],
    series: [{ id: "feed", kind: "line", xAxisId: "time", yAxisId: "value" }],
};

/** The feed: preallocated buffers, the filled length, and the walk's next value. */
function createFeed() {
    const [walk] = randomWalk({ points: WINDOW, series: 1, seed: 11 });
    const x = new Float64Array(CAPACITY);
    const y = new Float64Array(CAPACITY);
    x.set((walk as { x: Float64Array }).x);
    y.set((walk as { y: Float64Array }).y);
    let length = WINDOW;
    let seed = 17;
    const step = () => {
        // a small deterministic pseudo-random step (the walk's own generator is not exported)
        seed = (seed * 16807) % 2147483647;
        return (seed / 2147483647 - 0.5) * 2;
    };
    return {
        x,
        y,
        get length() {
            return length;
        },
        /** appends `count` points; returns how many old points were dropped first (0 or more) */
        append(count: number): number {
            let dropped = 0;
            if (length + count > CAPACITY) {
                dropped = length + count - WINDOW;
                x.copyWithin(0, dropped, length);
                y.copyWithin(0, dropped, length);
                length -= dropped;
            }
            for (let i = 0; i < count; i++) {
                x[length] = (x[length - 1] as number) + MINUTE;
                y[length] = (y[length - 1] as number) + step();
                length += 1;
            }
            return dropped;
        },
    };
}

/** The selection and focus after `dropped` points left the front: shifted, or gone. */
function remap(model: ChartModel, dropped: number) {
    const shift = (point: PointRef): PointRef | null =>
        point.index >= dropped
            ? { seriesId: point.seriesId, index: point.index - dropped }
            : null;
    const selection = model.get("selection");
    const focused = model.get("focused-point");
    const commands = [];
    if (selection.length > 0) {
        commands.push({
            command: "selection.set",
            payload: {
                points: selection
                    .map(shift)
                    .filter((point): point is PointRef => point !== null),
            },
        });
    }
    if (focused) {
        const next = shift(focused);
        commands.push(
            next
                ? { command: "point.focus", payload: next }
                : { command: "point.blur", payload: {} },
        );
    }
    if (commands.length > 0) {
        model.run("batch", { commands }, { meta: FEED_META });
    }
}

/** The app's sentences, quiet for its own remaps. */
const sentence = announce.formatter({
    seriesName: () => "Feed",
    x: format.instant,
    y: format.number,
});
const formatAnnouncement: AnnounceFormatter = (announcement) =>
    announcement.meta.source === FEED_META.source ? "" : sentence(announcement);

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
const drawLine = () => (
    <Chart.Line className="fill-none stroke-current stroke-[1.25]" />
);
const selectedPoint = (point: ChartPointDatum) => (
    <Chart.Point point={point} r={4} className="fill-current text-series-2" />
);
const tooltipContent = (target: HoverTarget) => (
    <>
        <span className="text-muted">{format.instant(target.x)}</span>
        <span className="tabular-nums">{format.number(target.y)}</span>
    </>
);

/** The cost of the data path, for the perf report: `data.set` and the view it invalidates. */
interface FeedStats {
    setMs: number[];
    viewMs: number[];
    drops: number;
    ticks: number;
}
declare global {
    interface Window {
        __pocFeed?: FeedStats;
    }
}

function ViewCost(props: { stats: FeedStats }) {
    const { engine } = useChart();
    useEffect(
        () =>
            engine.subscribe((change) => {
                if (change !== "view") return;
                // read on the next frame, once the parts have pulled the new view
                requestAnimationFrame(() => {
                    props.stats.viewMs.push(engine.get("view-stats").computeMs);
                });
            }),
        [engine, props.stats],
    );
    return null;
}

export default function LiveFeed() {
    const [feed] = useState(createFeed);
    const [data] = useState(() => {
        const store = createChartData();
        store.set("feed", {
            x: feed.x.subarray(0, feed.length),
            y: feed.y.subarray(0, feed.length),
        });
        return store;
    });
    const [model] = useState(() =>
        createChartModel(DOCUMENT, { extentOf: dataExtentOf(data) }),
    );
    const [running, setRunning] = useState(true);
    const status = useRef<HTMLSpanElement>(null);
    const [stats] = useState<FeedStats>(() => ({
        setMs: [],
        viewMs: [],
        drops: 0,
        ticks: 0,
    }));
    useEffect(() => {
        window.__pocFeed = stats;
    }, [stats]);

    useEffect(() => {
        if (!running) return;
        const timer = setInterval(() => {
            const dropped = feed.append(PER_TICK);
            const started = performance.now();
            data.set("feed", {
                x: feed.x.subarray(0, feed.length),
                y: feed.y.subarray(0, feed.length),
            });
            stats.setMs.push(performance.now() - started);
            stats.ticks += 1;
            if (dropped > 0) {
                stats.drops += 1;
                remap(model, dropped);
            }
            if (status.current) {
                status.current.dataset.ticks = String(stats.ticks);
                status.current.dataset.drops = String(stats.drops);
                status.current.textContent = `${stats.ticks} ticks, ${stats.drops} drops`;
            }
        }, TICK_MS);
        return () => clearInterval(timer);
    }, [running, feed, data, model, stats]);

    return (
        <div className="flex flex-col gap-3">
            <div className="flex items-center gap-3 text-sm">
                <p className="text-muted">
                    {WINDOW.toLocaleString("en")} points, {PER_TICK} more every{" "}
                    {TICK_MS} ms; the oldest {SLACK.toLocaleString("en")} are
                    dropped when the buffer fills. Hover, select and use the
                    keyboard while it runs.
                </p>
                <span
                    ref={status}
                    data-testid="feed-status"
                    data-ticks="0"
                    data-drops="0"
                    className="ms-auto tabular-nums text-muted"
                />
                <button
                    type="button"
                    data-testid="feed-toggle"
                    onClick={() => setRunning(!running)}
                    className="rounded border border-line px-2 py-1 hover:bg-soft"
                >
                    {running ? "Pause" : "Resume"}
                </button>
            </div>
            <Chart.Root
                model={model}
                data={data}
                insets={{ top: 16, bottom: 28, start: 56, end: 16 }}
                data-testid="chart"
                className="h-[360px] w-full select-none rounded-lg border border-line bg-base"
            >
                <Chart.Plot
                    aria-label="A live feed, one value a minute"
                    aria-roledescription="line chart"
                    className="cursor-crosshair outline-none data-focus-visible:outline-2 data-focus-visible:outline-ring data-panning:cursor-grabbing"
                >
                    <Chart.Gridlines
                        axisId="value"
                        lineClassName="stroke-line"
                    />
                    <Chart.Series itemClassName="text-series-1">
                        {drawLine}
                    </Chart.Series>
                    <Chart.Brush className="fill-accent/10 stroke-accent" />
                    <Chart.Axis axisId="time">{timeTick}</Chart.Axis>
                    <Chart.Axis axisId="value">{valueTick}</Chart.Axis>
                    <Chart.SelectedPoints>{selectedPoint}</Chart.SelectedPoints>
                    <Chart.Crosshair>
                        <Chart.CrosshairLine className="stroke-muted [stroke-dasharray:3_3]" />
                        <Chart.CrosshairMarker className="fill-base stroke-contrast stroke-2" />
                    </Chart.Crosshair>
                    <Chart.FocusIndicator
                        r={6}
                        data-testid="focus-indicator"
                        className="fill-none stroke-contrast stroke-2"
                    />
                </Chart.Plot>
                <Chart.Tooltip
                    data-testid="tooltip"
                    className="flex flex-col gap-0.5 rounded-md border border-line bg-base px-2 py-1 text-xs shadow-md translate-x-3 -translate-y-1/2"
                >
                    {tooltipContent}
                </Chart.Tooltip>
                <Chart.LiveRegion
                    data-testid="live-region"
                    className="sr-only"
                    format={formatAnnouncement}
                />
                <ViewCost stats={stats} />
                <FrameProbe />
            </Chart.Root>
        </div>
    );
}
