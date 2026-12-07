// The layout parts (Q8): `Chart.Marks` and `Chart.Guides` render a family's marks from the
// engine's layout view, with their state as data-* and no text of their own.
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
    Chart,
    type ChartContextValue,
    type ChartDocument,
    createChartData,
    type Mark,
} from "../src/index.ts";
import { createPolarLayout } from "../src/polar.ts";
import { Capture, fakeHost } from "./fixtures/chart.tsx";

afterEach(cleanup);

const PIE: ChartDocument = {
    version: 1,
    axes: [],
    series: [{ id: "share", kind: "pie" }],
};

function pieData() {
    const data = createChartData();
    data.set("share", {
        x: Float64Array.of(0, 1, 2),
        y: Float64Array.of(1, 1, 2),
    });
    return data;
}

function Pie(props: {
    into: { current: ChartContextValue | null };
    children?: React.ReactNode;
}) {
    return (
        <Chart.Root
            document={PIE}
            data={pieData()}
            host={fakeHost()}
            layout={createPolarLayout({ innerRadius: 0.5 })}
        >
            <Chart.Plot>
                <Chart.Guides />
                <Chart.Marks />
                {props.children}
            </Chart.Plot>
            <Capture into={props.into} />
        </Chart.Root>
    );
}

describe("Chart.Marks and Chart.Mark", () => {
    it("renders a path per slice with its shape and point as data-*", () => {
        const into = { current: null as ChartContextValue | null };
        const { container } = render(<Pie into={into} />);
        const marks = container.querySelectorAll('[data-chart-part="mark"]');
        expect(marks).toHaveLength(3);
        expect(marks[0]?.getAttribute("data-shape")).toBe("arc");
        expect(marks[0]?.getAttribute("data-series-id")).toBe("share");
        expect(marks[2]?.getAttribute("data-index")).toBe("2");
        expect(marks[0]?.getAttribute("d")).toMatch(/^M.*A.*Z$/);
        expect(container.textContent).toBe("");
    });

    it("fills a polygon even-odd, as the canvas and WebGL do, and leaves other shapes as they were", () => {
        const into = { current: null as ChartContextValue | null };
        const square = (x: number, size: number) =>
            Float64Array.of(x, x, x + size, x, x + size, x + size, x, x + size);
        const polygon: Mark = {
            seriesId: "share",
            index: 0,
            shape: { type: "polygon", rings: [square(0, 40), square(10, 20)] },
            x: 20,
            y: 20,
            value: 1,
        };
        const { container } = render(
            <Pie into={into}>
                <svg aria-hidden="true">
                    <Chart.Mark mark={polygon} data-testid="polygon" />
                </svg>
            </Pie>,
        );
        expect(
            container
                .querySelector('[data-testid="polygon"]')
                ?.getAttribute("fill-rule"),
        ).toBe("evenodd");
        const arcs = container.querySelectorAll('[data-shape="arc"]');
        expect(arcs[0]?.getAttribute("fill-rule")).toBeNull();
    });

    it("shows selection, hover, focus and explosion as data-* from the model and engine", () => {
        const into = { current: null as ChartContextValue | null };
        const { container } = render(<Pie into={into} />);
        const chart = into.current as ChartContextValue;
        act(() => {
            chart.model.run("selection.set", {
                points: [{ seriesId: "share", index: 1 }],
            });
            chart.model.run("slice.explode", { seriesId: "share", index: 2 });
            chart.model.run("point.focus", { seriesId: "share", index: 0 });
            // 3 o'clock, inside the ring: the second slice
            chart.engine.run("hover-at", { x: 650, y: 210 });
        });
        const mark = (index: number) =>
            container.querySelector(
                `[data-chart-part="mark"][data-index="${index}"]`,
            );
        expect(mark(1)?.hasAttribute("data-selected")).toBe(true);
        expect(mark(1)?.hasAttribute("data-hovered")).toBe(true);
        expect(mark(2)?.hasAttribute("data-exploded")).toBe(true);
        expect(mark(0)?.hasAttribute("data-focused")).toBe(true);
        expect(mark(0)?.hasAttribute("data-selected")).toBe(false);
    });

    it("filters by series and selection, and calls the app's children per mark", () => {
        const into = { current: null as ChartContextValue | null };
        const seen: Mark[] = [];
        const { container } = render(
            <Pie into={into}>
                <Chart.Marks selected data-testid="selected">
                    {(mark) => {
                        seen.push(mark);
                        return <Chart.Mark mark={mark} className="ring" />;
                    }}
                </Chart.Marks>
            </Pie>,
        );
        const layer = container.querySelector('[data-testid="selected"]');
        expect(layer?.children).toHaveLength(0);
        act(() => {
            into.current?.model.run("selection.set", {
                points: [{ seriesId: "share", index: 2 }],
            });
        });
        expect(layer?.children).toHaveLength(1);
        expect(layer?.firstElementChild?.getAttribute("class")).toBe("ring");
        expect(seen.at(-1)?.index).toBe(2);
    });
});

describe("Chart.Guides", () => {
    it("renders a radar's rings, spokes and areas, filtered by kind", () => {
        const data = createChartData();
        data.set("r", {
            x: Float64Array.of(0, 1, 2),
            y: Float64Array.of(3, 6, 9),
        });
        const { container } = render(
            <Chart.Root
                document={{
                    version: 1,
                    axes: [],
                    series: [{ id: "r", kind: "radar" }],
                }}
                data={data}
                host={fakeHost()}
                layout={createPolarLayout()}
            >
                <Chart.Plot>
                    <Chart.Guides kind="spoke" data-testid="spokes" />
                    <Chart.Guides />
                </Chart.Plot>
            </Chart.Root>,
        );
        expect(
            container.querySelectorAll(
                '[data-testid="spokes"] [data-chart-part="guide"]',
            ),
        ).toHaveLength(3);
        expect(
            container.querySelector('[data-kind="area"][data-series-id="r"]'),
        ).not.toBeNull();
        expect(container.textContent).toBe("");
    });
});
