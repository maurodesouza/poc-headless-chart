import { describe, expect, it } from "vitest";
import { createChartData } from "../../src/data/create-chart-data.ts";
import type { SeriesData } from "../../src/data/series-data.ts";
import { createChartEngine } from "../../src/engine/chart-engine.ts";
import type { ChartDocument } from "../../src/model/chart-types.ts";
import { createChartModel } from "../../src/model/create-chart-model.ts";
import {
    createStatsLayout,
    type StatsLayoutOptions,
} from "../../src/stats/create-stats-layout.ts";
import { binValues } from "../../src/transform/bin-values.ts";
import { createFakeHost, fakeElement, input } from "../fixtures/fake-host.ts";

const AXES: ChartDocument["axes"] = [
    { id: "x", dimension: "x", scale: "linear" },
    { id: "y", dimension: "y", scale: "linear" },
];

function chart(
    document: ChartDocument,
    series: Record<string, SeriesData & { sorted?: boolean }>,
    options: StatsLayoutOptions = {},
) {
    const data = createChartData();
    for (const [id, values] of Object.entries(series)) {
        const result = data.set(id, values, { sorted: values.sorted ?? true });
        if (result && "ok" in result && !result.ok)
            throw new Error(result.error.message);
    }
    const layout = createStatsLayout(options);
    const model = createChartModel(document);
    const fake = createFakeHost();
    const engine = createChartEngine({ model, data, host: fake.host, layout });
    const element = fakeElement();
    engine.adapter.attach(element);
    return { data, model, engine, element, fake };
}

const marks = (engine: ReturnType<typeof chart>["engine"]) =>
    engine.get("view").layout?.marks ?? [];

describe("histogram", () => {
    it("draws a bar per bin from its start to its end, the axes from the bins", () => {
        const bins = binValues([1, 2, 2, 3, 3, 3, 9], { count: 5 });
        const { engine } = chart(
            {
                version: 1,
                axes: AXES,
                series: [
                    { id: "h", kind: "histogram", xAxisId: "x", yAxisId: "y" },
                ],
            },
            { h: bins },
        );
        const view = engine.get("view");
        expect(view.axisBy.x?.domain).toEqual([0, 10]);
        expect(view.axisBy.y?.domain).toEqual([0, 5]);
        const bars = marks(engine);
        expect(bars).toHaveLength(bins.x.length);
        const tallest = bars.find((mark) => mark.value === 5);
        expect(tallest?.shape.type).toBe("rect");
        if (tallest?.shape.type !== "rect") throw new Error();
        // the plot is 1000 wide: a 2-unit bin is 200 px, less the 1 px gap
        expect(tallest.shape.width).toBeCloseTo(199);
        expect(tallest.shape.height).toBeCloseTo(400);
        expect(tallest.fields).toMatchObject({ x0: 2, x1: 4 });
    });
});

describe("box and violin", () => {
    const groups = {
        a: {
            x: new Float64Array(10).fill(0),
            y: Float64Array.of(1, 2, 3, 4, 5, 6, 7, 8, 9, 100),
            sorted: true,
        },
        b: {
            x: new Float64Array(5).fill(1),
            y: Float64Array.of(2, 4, 6, 8, 10),
        },
    };
    const doc = (kind: "box" | "violin"): ChartDocument => ({
        version: 1,
        axes: AXES,
        series: [
            { id: "a", kind, xAxisId: "x", yAxisId: "y" },
            { id: "b", kind, xAxisId: "x", yAxisId: "y" },
        ],
    });

    it("draws a box per series with Tukey whiskers and its outliers as points", () => {
        const { engine } = chart(doc("box"), groups);
        const all = marks(engine);
        const box = all.find(
            (mark) => mark.seriesId === "a" && mark.part === "box",
        );
        expect(box?.shape.type).toBe("box");
        expect(box?.fields).toMatchObject({
            median: 5.5,
            low: 1,
            high: 9,
            count: 10,
        });
        const outliers = all.filter((mark) => mark.part === "outlier");
        expect(outliers.map((mark) => [mark.seriesId, mark.index])).toEqual([
            ["a", 9],
        ]);
        expect(engine.get("view").axisBy.x?.domain).toEqual([-0.5, 1.5]);
    });

    it("walks the boxes by keyboard, down into the outliers and back, with the quartiles", () => {
        const { engine } = chart(doc("box"), groups);
        engine.run("key", { key: "ArrowRight" });
        expect(engine.get("focused-point")?.seriesId).toBe("a");
        expect(engine.get("announcement")).toMatchObject({
            kind: "focus",
            y: 5.5,
            position: 1,
            count: 2,
            fields: { q1: 3.25, median: 5.5, q3: 7.75, outliers: 1 },
        });
        engine.run("key", { key: "ArrowDown" });
        expect(engine.get("focused-point")).toMatchObject({
            seriesId: "a",
            index: 9,
            y: 100,
        });
        engine.run("key", { key: "ArrowUp" });
        engine.run("key", { key: "ArrowRight" });
        expect(engine.get("focused-point")?.seriesId).toBe("b");
        engine.run("key", { key: "ArrowDown" });
        expect(engine.get("focused-point")?.seriesId).toBe("b");
    });

    it("draws violins as mirrored density polygons on one width scale", () => {
        const { engine } = chart(doc("violin"), groups);
        const violin = marks(engine).find((mark) => mark.part === "violin");
        expect(violin?.shape.type).toBe("polygon");
        if (violin?.shape.type !== "polygon") throw new Error();
        const ring = violin.shape.rings[0] as Float64Array;
        // mirrored: the first point's x and the last point's x are symmetric about the centre
        expect(
            ((ring[0] as number) + (ring[ring.length - 2] as number)) / 2,
        ).toBeCloseTo(violin.x);
        expect(
            engine
                .get("view")
                .layout?.guides.filter((guide) => guide.kind === "median"),
        ).toHaveLength(2);
    });
});

describe("candlestick and OHLC", () => {
    function candles(n: number) {
        const x = Float64Array.from({ length: n }, (_, i) => i);
        const open = Float64Array.from(x, (i) => 100 + Math.sin(i / 10) * 5);
        const close = Float64Array.from(
            x,
            (i) => 100 + Math.sin((i + 1) / 10) * 5,
        );
        const high = Float64Array.from(
            x,
            (i) => Math.max(open[i] as number, close[i] as number) + 1,
        );
        const low = Float64Array.from(
            x,
            (i) => Math.min(open[i] as number, close[i] as number) - 1,
        );
        const volume = Float64Array.from(x, (i) => 10 + (i % 4));
        return { x, y: close, fields: { open, high, low, volume } };
    }
    const doc = (kind: "candlestick" | "ohlc"): ChartDocument => ({
        version: 1,
        axes: AXES,
        series: [{ id: "c", kind, xAxisId: "x", yAxisId: "y" }],
    });

    it("draws a candle and a volume bar per bar when they fit; the axes leave the volume pane", () => {
        const { engine } = chart(doc("candlestick"), { c: candles(50) });
        const all = marks(engine);
        expect(all.filter((mark) => mark.part === "volume")).toHaveLength(50);
        const first = all.find(
            (mark) => mark.shape.type === "candle" && mark.index === 0,
        );
        expect(first?.fields).toMatchObject({ bars: 1 });
        const view = engine.get("view");
        expect(view.axisBy.x?.domain).toEqual([-0.5, 49.5]);
        // the volume bars fill the bottom fifth at most, the tallest exactly
        const volumes = all.filter((mark) => mark.part === "volume");
        const tops = volumes.map((mark) =>
            mark.shape.type === "rect" ? mark.shape.y : 0,
        );
        expect(Math.min(...tops)).toBeCloseTo(400 - 80);
        // the price axis leaves that room under the lowest low
        const [low, high] = view.axisBy.y?.domain ?? [0, 0];
        let lowest = Number.POSITIVE_INFINITY;
        for (const mark of all)
            if (mark.fields?.low !== undefined)
                lowest = Math.min(lowest, mark.fields.low);
        expect((lowest - low) / (high - low)).toBeCloseTo(0.2);
    });

    it("draws no volume pane with a volume share of 0", () => {
        const { engine } = chart(
            doc("candlestick"),
            { c: candles(50) },
            { volumeShare: 0 },
        );
        const all = marks(engine);
        expect(all.filter((mark) => mark.part === "volume")).toHaveLength(0);
        expect(all.filter((mark) => mark.shape.type === "candle")).toHaveLength(
            50,
        );
    });

    it("aggregates a million bars per pixel column, keeping the envelope, and zooms back to bars", () => {
        const data = candles(1_000_000);
        const { engine, model } = chart(doc("ohlc"), { c: data });
        const all = marks(engine).filter((mark) => mark.part !== "volume");
        // 1000 px at 3 px a column
        expect(all.length).toBeLessThanOrEqual(334);
        expect(all[0]?.shape).toMatchObject({ type: "candle", style: "ohlc" });
        const high = Math.max(...all.map((mark) => mark.fields?.high ?? 0));
        let max = Number.NEGATIVE_INFINITY;
        for (const value of data.fields.high) max = Math.max(max, value);
        expect(high).toBe(max);
        model.run("viewport.zoom", { axisId: "x", domain: [1000, 1100] });
        // the price axis follows the zoom: the visible bars' lows to highs (with the volume room)
        let visibleHigh = Number.NEGATIVE_INFINITY;
        for (let i = 1000; i <= 1100; i++)
            visibleHigh = Math.max(visibleHigh, data.fields.high[i] as number);
        expect(engine.get("view").axisBy.y?.domain[1]).toBe(visibleHigh);
        expect(
            marks(engine)
                .filter((mark) => mark.part !== "volume")
                .every((mark) => mark.fields?.bars === 1),
        ).toBe(true);
    });

    it("announces a bar's open, high, low, close and volume, even inside an aggregated column", () => {
        const { engine } = chart(doc("candlestick"), { c: candles(5000) });
        engine.run("key", { key: "ArrowRight" });
        engine.run("key", { key: "ArrowRight" });
        expect(engine.get("announcement")).toMatchObject({
            kind: "focus",
            index: 1,
            position: 2,
            count: 5000,
            fields: { volume: 11 },
        });
        expect(engine.get("focused-point")?.index).toBe(1);
    });
});

describe("heatmap and calendar", () => {
    it("draws cells with a tone, walked as a grid", () => {
        // 3 columns × 2 rows, column-major (x ascending)
        const x = Float64Array.of(0, 0, 1, 1, 2, 2);
        const y = Float64Array.of(0, 1, 0, 1, 0, 1);
        const value = Float64Array.of(0, 10, 20, 30, 40, 50);
        const { engine } = chart(
            {
                version: 1,
                axes: AXES,
                series: [
                    { id: "m", kind: "heatmap", xAxisId: "x", yAxisId: "y" },
                ],
            },
            { m: { x, y, fields: { value } } },
        );
        const cells = marks(engine);
        expect(cells).toHaveLength(6);
        expect(cells[0]?.tone).toBe(0);
        expect(cells[5]?.tone).toBe(1);
        expect(engine.get("view").axisBy.x?.domain).toEqual([-0.5, 2.5]);
        engine.run("key", { key: "ArrowRight" });
        expect(engine.get("focused-point")?.index).toBe(0);
        engine.run("key", { key: "ArrowRight" });
        expect(engine.get("focused-point")?.index).toBe(2);
        engine.run("key", { key: "ArrowUp" });
        expect(engine.get("focused-point")?.index).toBe(3);
        expect(engine.get("announcement")).toMatchObject({
            kind: "focus",
            fields: { value: 30 },
        });
    });

    it("places a calendar's days in week columns, Monday first; the arrows move by week and day", () => {
        const DAY = 86_400_000;
        // 2026-06-01 is a Monday; 21 days
        const start = Date.UTC(2026, 5, 1);
        const x = Float64Array.from({ length: 21 }, (_, i) => start + i * DAY);
        const y = Float64Array.from(x, (_, i) => i);
        const { engine, element, fake } = chart(
            { version: 1, axes: [], series: [{ id: "cal", kind: "calendar" }] },
            { cal: { x, y } },
        );
        const cells = marks(engine);
        expect(cells).toHaveLength(21);
        const monday = cells[0];
        const sunday = cells[6];
        expect(sunday?.x).toBeCloseTo(monday?.x ?? 0);
        expect((sunday?.y ?? 0) - (monday?.y ?? 0)).toBeGreaterThan(0);
        expect(cells[7]?.x).toBeGreaterThan(monday?.x ?? 0);
        expect(engine.get("view").layout?.guides[0]).toMatchObject({
            kind: "month",
            value: start,
        });
        engine.run("key", { key: "ArrowRight" });
        engine.run("key", { key: "ArrowRight" });
        expect(engine.get("focused-point")?.index).toBe(7);
        engine.run("key", { key: "ArrowDown" });
        expect(engine.get("focused-point")?.index).toBe(8);
        // hover a cell
        element.dispatchEvent(
            input("pointermove", {
                clientX: monday?.x ?? 0,
                clientY: monday?.y ?? 0,
            }),
        );
        fake.frame();
        expect(engine.get("hover")?.target?.index).toBe(0);
    });
});

describe("a log axis", () => {
    it("places values on powers of ten with decade ticks", () => {
        const { engine } = chart(
            {
                version: 1,
                axes: [
                    { id: "x", dimension: "x", scale: "linear" },
                    {
                        id: "y",
                        dimension: "y",
                        scale: "log",
                        extent: [1, 1000],
                    },
                ],
                series: [{ id: "l", kind: "line", xAxisId: "x", yAxisId: "y" }],
            },
            {
                l: {
                    x: Float64Array.of(0, 1, 2),
                    y: Float64Array.of(1, 10, 1000),
                },
            },
        );
        const axis = engine.get("view").axisBy.y;
        expect(axis?.scale.kind).toBe("log");
        expect(axis?.ticks.map((tick) => tick.value)).toEqual(
            expect.arrayContaining([1, 10, 100, 1000]),
        );
        // 10 sits a third of the way up the 400 px plot
        if (axis?.scale.kind !== "log") throw new Error("not a log axis");
        expect(axis.scale.map(10)).toBeCloseTo(400 - 400 / 3);
    });
});

describe("box keyboard from no focus", () => {
    it("End goes to the last box, Home to the first", () => {
        const doc: ChartDocument = {
            version: 1,
            axes: AXES,
            series: [
                { id: "a", kind: "box", xAxisId: "x", yAxisId: "y" },
                { id: "b", kind: "box", xAxisId: "x", yAxisId: "y" },
            ],
        };
        const { engine } = chart(doc, {
            a: { x: new Float64Array(3), y: Float64Array.of(1, 2, 3) },
            b: { x: new Float64Array(3).fill(1), y: Float64Array.of(1, 2, 3) },
        });
        engine.run("key", { key: "End" });
        expect(engine.get("focused-point")?.seriesId).toBe("b");
        engine.run("key", { key: "Home" });
        expect(engine.get("focused-point")?.seriesId).toBe("a");
    });
});
