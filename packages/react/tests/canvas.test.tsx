import { act, cleanup, render } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    type CanvasHost,
    type CanvasPainter,
    ChartCanvas,
    type PaintMark,
} from "../src/canvas.ts";
import { Chart, type ChartContextValue } from "../src/index.ts";
import { Capture, createData, fakeHost, LINES } from "./fixtures/chart.tsx";

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

/** A canvas host for jsdom: no frames run, ratio 2, the tokens given. */
function canvasHost(tokens: Record<string, string> = {}): CanvasHost {
    return {
        requestFrame: () => 1,
        cancelFrame: () => {},
        now: () => 0,
        pixelRatio: () => 2,
        observePixelRatio: () => () => {},
        observeTheme: () => () => {},
        readStyle: () => ({
            getPropertyValue: (name: string) => tokens[name] ?? "",
        }),
    };
}

/** jsdom has no 2D context: a recording stand-in on every canvas. */
function stubContext() {
    const strokes: unknown[] = [];
    const context = new Proxy(
        { strokeStyle: "", fillStyle: "" } as Record<string, unknown>,
        {
            get(target, key: string) {
                if (key in target) return target[key];
                if (key === "stroke")
                    return () => strokes.push(target.strokeStyle);
                return () => {};
            },
            set(target, key: string, value) {
                target[key] = value;
                return true;
            },
        },
    );
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
        () => context as unknown as CanvasRenderingContext2D,
    );
    return strokes;
}

function CanvasChart(props: {
    into?: { current: ChartContextValue | null };
    painterRef?: React.Ref<CanvasPainter | null>;
    paint?: (context: CanvasRenderingContext2D, mark: PaintMark) => void;
    children?: React.ReactNode;
}) {
    return (
        <Chart.Root document={LINES} data={createData()} host={fakeHost()}>
            <Chart.Layer>
                <Chart.Gridlines axisId="y" />
            </Chart.Layer>
            <ChartCanvas
                host={canvasHost({
                    "--chart-series-a-color": "red",
                    "--chart-series-b-color": "blue",
                })}
                painterRef={props.painterRef}
                paint={props.paint}
            />
            <Chart.Plot>{props.children}</Chart.Plot>
            {props.into ? <Capture into={props.into} /> : null}
        </Chart.Root>
    );
}

describe("ChartCanvas (@poc/chart-react/canvas)", () => {
    it("renders a canvas under the plot that the core's painter draws, in token mode", () => {
        const strokes = stubContext();
        const painterRef = React.createRef<CanvasPainter>();
        const { container } = render(<CanvasChart painterRef={painterRef} />);
        const canvas = container.querySelector("canvas") as HTMLCanvasElement;
        expect(canvas.getAttribute("data-chart-part")).toBe("canvas");
        expect(canvas.getAttribute("data-mode")).toBe("tokens");
        expect(canvas.getAttribute("aria-hidden")).toBe("true");
        expect(canvas.style.pointerEvents).toBe("none");
        expect(canvas.style.position).toBe("absolute");
        // the root's 1000 × 400 at ratio 2
        expect(canvas.width).toBe(2000);
        expect(canvas.height).toBe(800);
        expect(strokes).toEqual(["red", "blue"]);
        expect(painterRef.current?.get("paint-stats").paints).toBe(1);
        // the plot is after it: stacked over it, taking the gestures
        expect(canvas.nextElementSibling?.getAttribute("data-chart-part")).toBe(
            "plot",
        );
    });

    it("repaints on a zoom without re-rendering the canvas element", () => {
        stubContext();
        const into = { current: null as ChartContextValue | null };
        const painterRef = React.createRef<CanvasPainter>();
        render(<CanvasChart into={into} painterRef={painterRef} />);
        act(() => {
            into.current?.model.run("viewport.zoom", {
                axisId: "x",
                domain: [10_000, 20_000],
            });
        });
        expect(painterRef.current?.get("paint-stats").paints).toBe(2);
    });

    it("paint function mode: the app's function draws each series, and a new one repaints", () => {
        stubContext();
        const first = vi.fn();
        const { rerender, container } = render(<CanvasChart paint={first} />);
        expect(first.mock.calls.map((call) => call[1].seriesId)).toEqual([
            "a",
            "b",
        ]);
        expect(
            container.querySelector("canvas")?.getAttribute("data-mode"),
        ).toBe("paint");
        const second = vi.fn();
        rerender(<CanvasChart paint={second} />);
        expect(second).toHaveBeenCalledTimes(2);
    });

    it("destroys the painter on unmount", () => {
        stubContext();
        const painterRef = React.createRef<CanvasPainter>();
        const { unmount } = render(<CanvasChart painterRef={painterRef} />);
        expect(painterRef.current).not.toBeNull();
        unmount();
        expect(painterRef.current).toBeNull();
    });
});

describe("Chart.Layer and Chart.SelectedPoints", () => {
    it("Chart.Layer is an svg over the root that takes no pointer input", () => {
        stubContext();
        const { container } = render(<CanvasChart />);
        const layer = container.querySelector(
            '[data-chart-part="layer"]',
        ) as SVGSVGElement;
        expect(layer.tagName).toBe("svg");
        expect(layer.style.pointerEvents).toBe("none");
        expect(
            layer.querySelectorAll('[data-chart-part="gridline"]').length,
        ).toBeGreaterThan(1);
    });

    it("draws a mark per selected point at its pixels, leaving out hidden series", () => {
        stubContext();
        const into = { current: null as ChartContextValue | null };
        const { container } = render(
            <CanvasChart into={into}>
                <Chart.SelectedPoints />
            </CanvasChart>,
        );
        const marks = () =>
            container.querySelectorAll(
                '[data-chart-part="selected-points"] [data-chart-part="point"]',
            );
        expect(marks()).toHaveLength(0);
        act(() => {
            into.current?.model.run("selection.set", {
                points: [
                    { seriesId: "a", index: 500 },
                    { seriesId: "b", index: 10 },
                ],
            });
        });
        expect(marks()).toHaveLength(2);
        const view = into.current?.engine.get("view");
        const x = view?.axisBy.x?.scale;
        if (!x || x.kind === "band") throw new Error("no x");
        const first = marks()[0] as Element;
        expect(Number(first.getAttribute("cx"))).toBeCloseTo(x.map(500_000), 3);
        expect(first.hasAttribute("data-selected")).toBe(true);
        act(() => {
            into.current?.model.run("series.hide", { seriesId: "b" });
        });
        expect(marks()).toHaveLength(1);
    });
});
