// The keyboard and screen reader parts: the plot is one tab stop, the focus indicator follows the
// keyboard, the live region holds only the app's text (throttled), and the data table renders
// only the rows in view.
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    type AnnounceFormatter,
    Chart,
    type ChartContextValue,
} from "../src/index.ts";
import { Capture, createData, fakeHost, LINES } from "./fixtures/chart.tsx";

afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

const format: AnnounceFormatter = (announcement) =>
    announcement.kind === "focus"
        ? `point ${announcement.position} of ${announcement.count}`
        : `[${announcement.kind}]`;

function A11yChart(props: {
    into?: { current: ChartContextValue | null };
    format?: AnnounceFormatter;
    throttleMs?: number;
}) {
    return (
        <Chart.Root
            document={LINES}
            data={createData()}
            host={fakeHost()}
            insets={{ start: 40, bottom: 20 }}
        >
            <Chart.Plot aria-label="Temperature">
                <Chart.FocusIndicator className="ring" />
            </Chart.Plot>
            <Chart.LiveRegion
                className="sr-only"
                format={props.format ?? format}
                throttleMs={props.throttleMs}
            />
            {props.into ? <Capture into={props.into} /> : null}
        </Chart.Root>
    );
}

const plotOf = (container: HTMLElement) =>
    container.querySelector('[data-chart-part="plot"]') as SVGSVGElement;
const regionOf = (container: HTMLElement) =>
    container.querySelector('[data-chart-part="live-region"]') as HTMLElement;

describe("Chart.Plot with the keyboard", () => {
    it("is one tab stop, a group named by the app", () => {
        const { container } = render(<A11yChart />);
        const plot = plotOf(container);
        expect(plot.getAttribute("tabindex")).toBe("0");
        expect(plot.getAttribute("role")).toBe("group");
        expect(plot.getAttribute("aria-label")).toBe("Temperature");
    });

    it("moves the focus with the arrows and shows the focus indicator", () => {
        const { container } = render(<A11yChart />);
        const plot = plotOf(container);
        act(() => plot.focus());
        expect(plot.hasAttribute("data-focused")).toBe(true);
        act(() => {
            fireEvent.keyDown(plot, { key: "ArrowRight" });
        });
        expect(plot.hasAttribute("data-focus-visible")).toBe(true);
        const indicator = container.querySelector(
            '[data-chart-part="focus-indicator"]',
        );
        expect(indicator?.getAttribute("data-series-id")).toBe("a");
        expect(indicator?.getAttribute("class")).toBe("ring");
        act(() => {
            fireEvent.keyDown(plot, { key: "ArrowRight" });
        });
        expect(
            container
                .querySelector('[data-chart-part="focus-indicator"]')
                ?.getAttribute("data-index"),
        ).toBe("1");
        act(() => plot.blur());
        expect(
            container.querySelector('[data-chart-part="focus-indicator"]'),
        ).toBeNull();
    });
});

describe("Chart.LiveRegion", () => {
    it("is a polite, atomic status holding only the app's text", () => {
        const { container } = render(<A11yChart throttleMs={0} />);
        const region = regionOf(container);
        expect(region.getAttribute("role")).toBe("status");
        expect(region.getAttribute("aria-live")).toBe("polite");
        expect(region.getAttribute("aria-atomic")).toBe("true");
        expect(region.textContent).toBe("");
        const plot = plotOf(container);
        act(() => {
            plot.focus();
            fireEvent.keyDown(plot, { key: "ArrowRight" });
        });
        expect(region.textContent).toBe("point 1 of 1000");
        act(() => {
            fireEvent.keyDown(plot, { key: "Enter" });
        });
        expect(region.textContent).toBe("[selection]");
    });

    it("says nothing when the formatter returns an empty string", () => {
        const { container } = render(
            <A11yChart format={() => ""} throttleMs={0} />,
        );
        const plot = plotOf(container);
        act(() => {
            plot.focus();
            fireEvent.keyDown(plot, { key: "ArrowRight" });
        });
        expect(regionOf(container).textContent).toBe("");
    });

    it("throttles a burst: the first at once, the last when it settles", () => {
        vi.useFakeTimers();
        const { container } = render(<A11yChart throttleMs={300} />);
        const plot = plotOf(container);
        const region = regionOf(container);
        act(() => {
            plot.focus();
            fireEvent.keyDown(plot, { key: "ArrowRight" });
        });
        expect(region.textContent).toBe("point 1 of 1000");
        act(() => {
            for (let i = 0; i < 5; i++) {
                fireEvent.keyDown(plot, { key: "ArrowRight" });
            }
        });
        expect(region.textContent).toBe("point 1 of 1000");
        act(() => {
            vi.advanceTimersByTime(300);
        });
        expect(region.textContent).toBe("point 6 of 1000");
    });
});

function Table() {
    return (
        <Chart.Root document={LINES} data={createData()} host={fakeHost()}>
            <Chart.DataTable
                seriesId="a"
                rowHeight={20}
                overscan={2}
                header={
                    <>
                        <th>x</th>
                        <th>y</th>
                    </>
                }
            >
                {(row) => {
                    return (
                        <>
                            <td>{row.x}</td>
                            <td>{row.y.toFixed(1)}</td>
                        </>
                    );
                }}
            </Chart.DataTable>
        </Chart.Root>
    );
}

describe("Chart.DataTable", () => {
    it("reads a store beside the chart through `data`, and throws with neither", () => {
        const { container } = render(
            <Chart.DataTable seriesId="b" rowHeight={20} data={createData()}>
                {(row) => <td>{row.y}</td>}
            </Chart.DataTable>,
        );
        expect(
            container.querySelector('[data-chart-part="data-table-row"] td')
                ?.textContent,
        ).toBe("0");
        const error = vi.spyOn(console, "error").mockImplementation(() => {});
        expect(() =>
            render(
                <Chart.DataTable seriesId="b" rowHeight={20}>
                    {() => null}
                </Chart.DataTable>,
            ),
        ).toThrow(/inside <Chart.Root> or get `data`/);
        error.mockRestore();
    });

    it("renders the rows in view only, with the real count and places", () => {
        const { container } = render(<Table />);
        const scroller = container.querySelector(
            '[data-chart-part="data-table"]',
        ) as HTMLDivElement;
        expect(scroller.style.overflow).toBe("auto");
        const table = container.querySelector("table");
        expect(table?.getAttribute("aria-rowcount")).toBe("1001");
        // jsdom has no layout: a zero-height view renders the overscan and one row
        const rows = container.querySelectorAll(
            '[data-chart-part="data-table-row"]',
        );
        expect(rows.length).toBe(3);
        expect(rows[0]?.getAttribute("aria-rowindex")).toBe("2");

        Object.defineProperty(scroller, "clientHeight", { value: 100 });
        scroller.scrollTop = 2000;
        act(() => {
            fireEvent.scroll(scroller);
        });
        const after = container.querySelectorAll(
            '[data-chart-part="data-table-row"]',
        );
        expect(after[0]?.getAttribute("data-index")).toBe("98");
        expect(after[0]?.getAttribute("aria-rowindex")).toBe("100");
        expect(after.length).toBe(2 + 6 + 2);
        const spacers = container.querySelectorAll(
            '[data-chart-part="data-table-spacer"]',
        );
        expect((spacers[0] as HTMLElement).style.height).toBe("1960px");
        expect((spacers[1] as HTMLElement).style.height).toBe(
            `${(1000 - 108) * 20}px`,
        );
    });
});
