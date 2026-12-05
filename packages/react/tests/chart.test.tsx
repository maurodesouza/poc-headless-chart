import { act, cleanup, fireEvent, render } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    Chart,
    type ChartContextValue,
    createChartModel,
    dataExtentOf,
    type SeriesView,
} from "../src/index.ts";
import {
    BARS,
    Capture,
    createData,
    fakeHost,
    LINES,
} from "./fixtures/chart.tsx";

afterEach(cleanup);

const line = () => <Chart.Line />;

function LineChart(props: {
    into?: { current: ChartContextValue | null };
    children?: React.ReactNode;
    data?: ReturnType<typeof createData>;
}) {
    return (
        <Chart.Root
            document={LINES}
            data={props.data ?? createData()}
            host={fakeHost()}
            insets={{ start: 40, bottom: 20 }}
        >
            <Chart.Plot>
                <Chart.Series>{line}</Chart.Series>
                {props.children}
            </Chart.Plot>
            {props.into ? <Capture into={props.into} /> : null}
        </Chart.Root>
    );
}

/** A chart whose plot takes the given callback ref. */
function RefPlot(props: {
    refCallback: (element: Element | null) => void;
    into: { current: ChartContextValue | null };
}) {
    return (
        <Chart.Root document={LINES} data={createData()} host={fakeHost()}>
            <Chart.Plot ref={props.refCallback} />
            <Capture into={props.into} />
        </Chart.Root>
    );
}

describe("Chart.Root, Chart.Plot, Chart.Series", () => {
    it("draws each visible series as a path from the engine's view", () => {
        const { container } = render(<LineChart />);
        const root = container.querySelector('[data-chart-part="root"]');
        expect(root).not.toBeNull();
        const svg = container.querySelector('svg[data-chart-part="plot"]');
        expect(svg).not.toBeNull();
        const groups = container.querySelectorAll(
            'g[data-chart-part="series"]',
        );
        expect(
            [...groups].map((g) => g.getAttribute("data-series-id")),
        ).toEqual(["a", "b"]);
        const paths = container.querySelectorAll(
            'path[data-chart-part="line"]',
        );
        expect(paths).toHaveLength(2);
        for (const path of paths) expect(path.getAttribute("d")).toMatch(/^M/);
    });

    it("clips the series to the plot", () => {
        const { container } = render(<LineChart />);
        const layer = container.querySelector(
            '[data-chart-part="series-layer"]',
        );
        const clip = container.querySelector('[data-chart-part="plot-clip"]');
        expect(layer?.getAttribute("clip-path")).toBe(`url(#${clip?.id})`);
        const rect = container.querySelector(
            '[data-chart-part="plot-clip-rect"]',
        );
        expect(rect?.getAttribute("x")).toBe("40");
        expect(rect?.getAttribute("width")).toBe("960");
        expect(rect?.getAttribute("height")).toBe("380");
    });

    it("writes only structural inline style, and touch-action on the plot", () => {
        const { container } = render(<LineChart />);
        const root = container.querySelector<HTMLElement>(
            '[data-chart-part="root"]',
        );
        const svg = container.querySelector<SVGElement>(
            '[data-chart-part="plot"]',
        );
        expect(root?.getAttribute("style")).toBe("position: relative;");
        expect(svg?.style.position).toBe("absolute");
        expect(svg?.style.touchAction).toBe("none");
    });

    it("re-renders the paths on a zoom, and marks the root and plot zoomed", () => {
        const into = { current: null as ChartContextValue | null };
        const { container } = render(<LineChart into={into} />);
        const before = container
            .querySelector('[data-chart-part="line"]')
            ?.getAttribute("d");
        act(() => {
            into.current?.model.run("viewport.zoom", {
                axisId: "x",
                domain: [100_000, 200_000],
            });
        });
        const after = container
            .querySelector('[data-chart-part="line"]')
            ?.getAttribute("d");
        expect(after).not.toBe(before);
        expect(
            container
                .querySelector('[data-chart-part="root"]')
                ?.hasAttribute("data-zoomed"),
        ).toBe(true);
        expect(
            container
                .querySelector('[data-chart-part="plot"]')
                ?.hasAttribute("data-zoomed"),
        ).toBe(true);
    });

    it("zooms on a wheel over the plot (the engine's gesture, committed on the host's frame)", () => {
        const frames: ((time: number) => void)[] = [];
        const host = {
            ...fakeHost(),
            requestFrame: (callback: (time: number) => void) =>
                frames.push(callback),
        };
        const into = { current: null as ChartContextValue | null };
        const { container } = render(
            <Chart.Root document={LINES} data={createData()} host={host}>
                <Chart.Plot />
                <Capture into={into} />
            </Chart.Root>,
        );
        const svg = container.querySelector(
            '[data-chart-part="plot"]',
        ) as Element;
        fireEvent.wheel(svg, { deltaY: -200, clientX: 500, clientY: 200 });
        act(() => {
            for (const frame of frames.splice(0)) frame(0);
        });
        expect(Object.keys(into.current?.model.get("viewport") ?? {})).toEqual([
            "x",
        ]);
    });
});

function Bare() {
    return (
        <Chart.Root
            document={LINES}
            data={createData()}
            host={fakeHost()}
            insets={{ start: 40, bottom: 20 }}
        >
            <Chart.Plot>
                <Chart.Gridlines axisId="y" />
                <Chart.Series>{line}</Chart.Series>
                <Chart.Axis axisId="x">
                    <Chart.AxisLine />
                </Chart.Axis>
                <Chart.Axis axisId="y">
                    {(tick) => <Chart.AxisTick tick={tick} />}
                </Chart.Axis>
                <Chart.Crosshair />
                <Chart.Brush />
            </Chart.Plot>
            <Chart.Tooltip>{() => null}</Chart.Tooltip>
            <Chart.Legend>
                {(series) => <Chart.LegendItem seriesId={series.id} />}
            </Chart.Legend>
        </Chart.Root>
    );
}

describe("the primitive contract", () => {
    it("marks every element it renders with data-chart-part, and renders no text or name", () => {
        const { container } = render(<Bare />);
        const elements = [...container.querySelectorAll("*")];
        expect(elements.length).toBeGreaterThan(10);
        expect(
            elements.filter(
                (element) => !element.hasAttribute("data-chart-part"),
            ),
        ).toEqual([]);
        expect(container.textContent).toBe("");
        expect(
            container.querySelectorAll(
                "[aria-label], [aria-labelledby], [title]",
            ),
        ).toHaveLength(0);
    });

    it("writes booleans as present or absent data attributes", () => {
        const { container } = render(<Bare />);
        const item = container.querySelector('[data-chart-part="legend-item"]');
        expect(item?.hasAttribute("data-hidden")).toBe(false);
        expect(item?.getAttribute("aria-pressed")).toBe("true");
        fireEvent.click(item as Element);
        expect(item?.getAttribute("data-hidden")).toBe("");
        expect(item?.getAttribute("aria-pressed")).toBe("false");
    });

    it("takes className and style as values or functions of the state; structural style wins", () => {
        const { container } = render(
            <Chart.Root
                document={LINES}
                data={createData()}
                host={fakeHost()}
                className="chart"
                style={{ position: "static", color: "red" }}
            >
                <Chart.Plot
                    className={(state) => (state.zoomed ? "zoomed" : "full")}
                >
                    <Chart.Series
                        itemClassName={(state) => `series-${state.seriesId}`}
                    >
                        {() => (
                            <Chart.Line
                                className={(state) => `line-${state.kind}`}
                                style={() => ({ opacity: 0.5 })}
                            />
                        )}
                    </Chart.Series>
                </Chart.Plot>
            </Chart.Root>,
        );
        const root = container.querySelector<HTMLElement>(
            '[data-chart-part="root"]',
        );
        expect(root?.className).toBe("chart");
        expect(root?.style.position).toBe("relative");
        expect(root?.style.color).toBe("red");
        expect(
            container
                .querySelector('[data-chart-part="plot"]')
                ?.getAttribute("class"),
        ).toBe("full");
        expect(
            container
                .querySelector('[data-series-id="b"]')
                ?.getAttribute("class"),
        ).toBe("series-b");
        const path = container.querySelector<SVGPathElement>(
            '[data-chart-part="line"]',
        );
        expect(path?.getAttribute("class")).toBe("line-line");
        expect(path?.style.opacity).toBe("0.5");
    });

    it("replaces an element with `render` (an element or a function), keeping its props", () => {
        const { container } = render(
            <Chart.Root
                document={LINES}
                data={createData()}
                host={fakeHost()}
                render={<section id="mine" />}
            >
                <Chart.Plot>
                    <Chart.Series>
                        {() => (
                            <Chart.Line
                                render={(props, state) => (
                                    <path
                                        {...props}
                                        data-dashed={
                                            state.seriesId === "b"
                                                ? ""
                                                : undefined
                                        }
                                    />
                                )}
                            />
                        )}
                    </Chart.Series>
                </Chart.Plot>
            </Chart.Root>,
        );
        const root = container.querySelector('[data-chart-part="root"]');
        expect(root?.tagName).toBe("SECTION");
        expect(root?.id).toBe("mine");
        const dashed = container.querySelectorAll(
            '[data-chart-part="line"][data-dashed]',
        );
        expect(dashed).toHaveLength(1);
        expect(dashed[0]?.getAttribute("data-series-id")).toBe("b");
    });

    it("forwards refs and composes handlers, internal first", () => {
        const ref = React.createRef<SVGSVGElement>();
        const onClick = vi.fn();
        const { container } = render(
            <Chart.Root document={LINES} data={createData()} host={fakeHost()}>
                <Chart.Plot ref={ref} />
                <Chart.Legend>
                    {(series) => (
                        <Chart.LegendItem
                            seriesId={series.id}
                            onClick={onClick}
                        />
                    )}
                </Chart.Legend>
            </Chart.Root>,
        );
        expect(ref.current?.getAttribute("data-chart-part")).toBe("plot");
        fireEvent.click(
            container.querySelector(
                '[data-chart-part="legend-item"]',
            ) as Element,
        );
        expect(onClick).toHaveBeenCalledTimes(1);
        expect(
            container.querySelectorAll(
                '[data-chart-part="line"], [data-chart-part="series"]',
            ),
        ).toHaveLength(0);
    });
    it("swaps a consumer's callback ref on a mounted part without re-attaching the engine", () => {
        const first = vi.fn();
        const second = vi.fn();
        const into = { current: null as ChartContextValue | null };
        const { rerender, unmount } = render(
            <RefPlot refCallback={first} into={into} />,
        );
        const plot = first.mock.calls[0]?.[0] as Element;
        expect(plot.getAttribute("data-chart-part")).toBe("plot");
        const adapter = into.current?.engine.adapter;
        if (!adapter) throw new Error("no engine");
        const attach = vi.spyOn(adapter, "attach");
        rerender(<RefPlot refCallback={second} into={into} />);
        // the old ref is detached, the new one gets the same element; the engine stays attached
        expect(first).toHaveBeenLastCalledWith(null);
        expect(second).toHaveBeenCalledWith(plot);
        expect(attach).not.toHaveBeenCalled();
        unmount();
        expect(second).toHaveBeenLastCalledWith(null);
    });
});

describe("render counts", () => {
    it("a pointer move re-renders the crosshair and the tooltip only", () => {
        const counts = { line: 0, tick: 0, tooltip: 0, crosshair: 0 };
        const lineRender = (series: SeriesView) => {
            counts.line++;
            return <Chart.Line series={series} />;
        };
        const tickRender = (tick: { value: number; position: number }) => {
            counts.tick++;
            return <Chart.AxisTick tick={tick} />;
        };
        const into = { current: null as ChartContextValue | null };
        render(
            <Chart.Root
                document={LINES}
                data={createData()}
                host={fakeHost()}
                insets={{ start: 40, bottom: 20 }}
            >
                <Chart.Plot>
                    <Chart.Series>{lineRender}</Chart.Series>
                    <Chart.Axis axisId="x">{tickRender}</Chart.Axis>
                    <Chart.Crosshair>
                        {() => {
                            counts.crosshair++;
                            return <Chart.CrosshairLine />;
                        }}
                    </Chart.Crosshair>
                </Chart.Plot>
                <Chart.Tooltip>
                    {(target) => {
                        counts.tooltip++;
                        return <span>{target.seriesId}</span>;
                    }}
                </Chart.Tooltip>
                <Capture into={into} />
            </Chart.Root>,
        );
        const settled = { ...counts };
        act(() => {
            into.current?.engine.run("hover-at", { x: 300, y: 200 });
        });
        act(() => {
            into.current?.engine.run("hover-at", { x: 500, y: 150 });
        });
        expect(counts.line).toBe(settled.line);
        expect(counts.tick).toBe(settled.tick);
        expect(counts.crosshair).toBe(settled.crosshair + 2);
        expect(counts.tooltip).toBe(settled.tooltip + 2);
    });

    it("a zoom re-renders the series whose geometry changed", () => {
        let lines = 0;
        const lineRender = (series: SeriesView) => {
            lines++;
            return <Chart.Line series={series} />;
        };
        const into = { current: null as ChartContextValue | null };
        render(
            <Chart.Root document={LINES} data={createData()} host={fakeHost()}>
                <Chart.Plot>
                    <Chart.Series>{lineRender}</Chart.Series>
                </Chart.Plot>
                <Capture into={into} />
            </Chart.Root>,
        );
        const settled = lines;
        act(() => {
            into.current?.model.run("viewport.zoom", {
                axisId: "x",
                domain: [0, 500_000],
            });
        });
        expect(lines).toBe(settled + 2);
        act(() => {
            into.current?.model.run("selection.set", { points: [] });
        });
        expect(lines).toBe(settled + 2);
    });
});

describe("the other parts", () => {
    it("shows the tooltip and the crosshair on the point under the pointer", () => {
        const into = { current: null as ChartContextValue | null };
        const { container } = render(
            <LineChart into={into}>
                <Chart.Crosshair />
            </LineChart>,
        );
        expect(
            container.querySelector('[data-chart-part="crosshair"]'),
        ).toBeNull();
        act(() => {
            into.current?.engine.run("hover-at", { x: 500, y: 190 });
        });
        const marker = container.querySelector(
            '[data-chart-part="crosshair-marker"]',
        );
        expect(marker).not.toBeNull();
        const target = into.current?.engine.get("hover")?.target;
        expect(marker?.getAttribute("cx")).toBe(String(target?.px));
        act(() => {
            into.current?.engine.run("clear-hover");
        });
        expect(
            container.querySelector('[data-chart-part="crosshair"]'),
        ).toBeNull();
    });

    it("places the tooltip with a structural transform and gives it the target", () => {
        const into = { current: null as ChartContextValue | null };
        const { container } = render(
            <Chart.Root document={LINES} data={createData()} host={fakeHost()}>
                <Chart.Plot />
                <Chart.Tooltip className={(state) => `side-${state.side}`}>
                    {(target) => <span>{target.seriesId}</span>}
                </Chart.Tooltip>
                <Capture into={into} />
            </Chart.Root>,
        );
        act(() => {
            into.current?.engine.run("hover-at", { x: 900, y: 200 });
        });
        const tooltip = container.querySelector<HTMLElement>(
            '[data-chart-part="tooltip"]',
        );
        const target = into.current?.engine.get("hover")?.target;
        expect(tooltip?.style.transform).toMatch(
            new RegExp(
                `^translate\\(${Math.floor(target?.px ?? 0)}\\.\\d+px, ${Math.floor(target?.py ?? 0)}\\.\\d+px\\)$`,
            ),
        );
        expect(tooltip?.style.pointerEvents).toBe("none");
        expect(tooltip?.className).toBe("side-left");
        expect(tooltip?.textContent).toBe(target?.seriesId);
    });

    it("draws grouped bars, and marks the selected one", () => {
        const into = { current: null as ChartContextValue | null };
        const { container } = render(
            <Chart.Root document={BARS} data={createData()} host={fakeHost()}>
                <Chart.Plot>
                    <Chart.Series>{() => <Chart.Bars />}</Chart.Series>
                </Chart.Plot>
                <Capture into={into} />
            </Chart.Root>,
        );
        const bars = container.querySelectorAll('rect[data-chart-part="bar"]');
        expect(bars).toHaveLength(6);
        act(() => {
            into.current?.model.run("selection.set", {
                points: [{ seriesId: "q", index: 2 }],
            });
        });
        const selected = container.querySelectorAll("[data-selected]");
        expect(
            [...selected].map((element) =>
                element.getAttribute("data-chart-part"),
            ),
        ).toEqual(["series", "bar"]);
    });

    it("places axis ticks on the plot's edge, mirrored in rtl", () => {
        const { container, rerender } = render(
            <Chart.Root
                document={LINES}
                data={createData()}
                host={fakeHost()}
                insets={{ start: 40, bottom: 20 }}
            >
                <Chart.Plot>
                    <Chart.Axis axisId="y">
                        {(tick) => <Chart.AxisTick tick={tick} />}
                    </Chart.Axis>
                </Chart.Plot>
            </Chart.Root>,
        );
        const first = () =>
            container
                .querySelector('[data-chart-part="axis-tick"]')
                ?.getAttribute("transform");
        expect(first()).toMatch(/^translate\(40 /);
        rerender(
            <Chart.Root
                document={LINES}
                data={createData()}
                host={fakeHost()}
                insets={{ start: 40, bottom: 20 }}
                dir="rtl"
            >
                <Chart.Plot>
                    <Chart.Axis axisId="y">
                        {(tick) => <Chart.AxisTick tick={tick} />}
                    </Chart.Axis>
                </Chart.Plot>
            </Chart.Root>,
        );
        expect(first()).toMatch(/^translate\(960 /);
    });

    it("reports commits and applies a controlled viewport", () => {
        const onViewportChange = vi.fn();
        const onSelectionChange = vi.fn();
        const into = { current: null as ChartContextValue | null };
        const data = createData();
        const { rerender } = render(
            <Chart.Root
                document={LINES}
                data={data}
                host={fakeHost()}
                viewport={{ x: [0, 100_000] }}
                onViewportChange={onViewportChange}
                onSelectionChange={onSelectionChange}
            >
                <Chart.Plot />
                <Capture into={into} />
            </Chart.Root>,
        );
        expect(into.current?.model.get("viewport")).toEqual({
            x: [0, 100_000],
        });
        rerender(
            <Chart.Root
                document={LINES}
                data={data}
                host={fakeHost()}
                viewport={{}}
                onViewportChange={onViewportChange}
                onSelectionChange={onSelectionChange}
            >
                <Chart.Plot />
                <Capture into={into} />
            </Chart.Root>,
        );
        expect(into.current?.model.get("viewport")).toEqual({});
        expect(onViewportChange).toHaveBeenLastCalledWith(
            {},
            expect.objectContaining({ command: "viewport.reset" }),
        );
        act(() => {
            into.current?.model.run("selection.set", {
                points: [{ seriesId: "a", index: 3 }],
            });
        });
        expect(onSelectionChange).toHaveBeenCalledWith(
            [{ seriesId: "a", index: 3 }],
            expect.anything(),
        );
    });

    it("draws a point per drawn data point, none while downsampled", () => {
        const into = { current: null as ChartContextValue | null };
        const data = createData();
        // 8 000 points on a 1 000 px plot: downsampled
        const x = new Float64Array(8000).map((_, i) => i * 125);
        data.set("a", { x, y: new Float64Array(8000).map((_, i) => i % 10) });
        const { container } = render(
            <Chart.Root document={LINES} data={data} host={fakeHost()}>
                <Chart.Plot>
                    <Chart.Series kind="line">
                        {() => <Chart.Points />}
                    </Chart.Series>
                </Chart.Plot>
                <Capture into={into} />
            </Chart.Root>,
        );
        const pointsOf = (id: string) =>
            container.querySelectorAll(
                `circle[data-chart-part="point"][data-series-id="${id}"]`,
            );
        expect(pointsOf("a")).toHaveLength(0);
        // b: 1 000 points, not downsampled: one circle each
        expect(pointsOf("b")).toHaveLength(1000);
        act(() => {
            into.current?.model.run("viewport.zoom", {
                axisId: "x",
                domain: [10_000, 12_000],
            });
        });
        const a = [...pointsOf("a")];
        expect(a.length).toBeGreaterThan(5);
        expect(a.length).toBeLessThan(25);
        const first = a[0] as Element;
        const index = Number(first.getAttribute("data-index"));
        expect(index * 125).toBeLessThanOrEqual(10_000);
        act(() => {
            into.current?.model.run("selection.set", {
                points: [{ seriesId: "a", index: index + 1 }],
            });
        });
        expect(a[1]?.hasAttribute("data-selected")).toBe(true);
        expect(first.hasAttribute("data-selected")).toBe(false);
    });

    it("applies controlled hidden series and selection, and reports their changes", () => {
        const onHiddenSeriesChange = vi.fn();
        const into = { current: null as ChartContextValue | null };
        const data = createData();
        const chart = (
            hiddenSeries: readonly string[],
            selection: { seriesId: string; index: number }[],
        ) => (
            <Chart.Root
                document={LINES}
                data={data}
                host={fakeHost()}
                hiddenSeries={hiddenSeries}
                selection={selection}
                onHiddenSeriesChange={onHiddenSeriesChange}
            >
                <Chart.Plot>
                    <Chart.Series>{line}</Chart.Series>
                </Chart.Plot>
                <Capture into={into} />
            </Chart.Root>
        );
        const { container, rerender } = render(
            chart(["b"], [{ seriesId: "a", index: 2 }]),
        );
        expect(
            container.querySelectorAll('[data-chart-part="series"]'),
        ).toHaveLength(1);
        expect(into.current?.model.get("selection")).toEqual([
            { seriesId: "a", index: 2 },
        ]);
        // the first value is applied before any commit listener: no change to report
        expect(onHiddenSeriesChange).not.toHaveBeenCalled();
        rerender(chart([], []));
        expect(
            container.querySelectorAll('[data-chart-part="series"]'),
        ).toHaveLength(2);
        expect(into.current?.model.get("selection")).toEqual([]);
        expect(onHiddenSeriesChange).toHaveBeenLastCalledWith(
            [],
            expect.anything(),
        );
    });

    it("holds no model or data subscription after unmount, StrictMode included", () => {
        const live = { model: 0, data: 0 };
        const counted = <T extends (listener: never) => () => void>(
            subscribe: T,
            key: "model" | "data",
        ) =>
            ((listener: never) => {
                live[key]++;
                const stop = subscribe(listener);
                return () => {
                    live[key]--;
                    stop();
                };
            }) as T;
        const source = createData();
        const data = {
            ...source,
            subscribe: counted(source.subscribe, "data"),
        };
        const base = createChartModel(LINES, {
            extentOf: dataExtentOf(source),
        });
        const model = { ...base, subscribe: counted(base.subscribe, "model") };
        const { unmount } = render(
            <React.StrictMode>
                <Chart.Root model={model} data={data} host={fakeHost()}>
                    <Chart.Plot>
                        <Chart.Series>{line}</Chart.Series>
                        <Chart.Crosshair />
                    </Chart.Plot>
                    <Chart.Legend>
                        {(series) => <Chart.LegendItem seriesId={series.id} />}
                    </Chart.Legend>
                </Chart.Root>
            </React.StrictMode>,
        );
        expect(live.model).toBeGreaterThan(0);
        expect(live.data).toBeGreaterThan(0);
        unmount();
        expect(live).toEqual({ model: 0, data: 0 });
    });
});
