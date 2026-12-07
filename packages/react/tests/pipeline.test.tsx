// A layout on the render pipeline (Epic G) in SVG: `Chart.Marks` lists the buffers' marks, makes
// only the hovered one for `hovered`, and during a zoom keeps the marks drawn at rest under one
// transform that follows the viewport, drawing them again at rest.
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
    type BufferView,
    Chart,
    type ChartContextValue,
    type ChartDocument,
    type ChartLayout,
    cartesianTransform,
    createChartData,
    isBufferView,
    marksToBuffers,
} from "../src/index.ts";
import { Capture, fakeHost } from "./fixtures/chart.tsx";

afterEach(cleanup);

const DOCUMENT: ChartDocument = {
    version: 1,
    axes: [
        { id: "x", dimension: "x", scale: "linear" },
        { id: "y", dimension: "y", scale: "linear" },
    ],
    series: [{ id: "s", kind: "box", xAxisId: "x", yAxisId: "y" }],
};

/** ten squares along a diagonal, in data space 0..100 */
const LAYOUT: ChartLayout = {
    family: "test",
    buffers: ({ plot }) => ({
        buffers: marksToBuffers(
            Array.from({ length: 10 }, (_, index) => ({
                seriesId: "s",
                index,
                shape: {
                    type: "rect" as const,
                    x: index * 10,
                    y: index * 10,
                    width: 5,
                    height: 5,
                },
                x: index * 10 + 2.5,
                y: index * 10 + 2.5,
                value: index,
            })),
        ),
        frame: { ...plot, cx: 0, cy: 0, radius: 0, innerRadius: 0 },
    }),
    transform: ({ axisBy }) => cartesianTransform(axisBy, "x", "y"),
    extent: () => [0, 100],
};

function chart(
    frames: ((time: number) => void)[] = [],
    layout: ChartLayout = LAYOUT,
) {
    const into = { current: null as ChartContextValue | null };
    const data = createChartData();
    data.set("s", { x: Float64Array.of(0), y: Float64Array.of(0) });
    const host = {
        ...fakeHost(),
        requestFrame: (callback: (time: number) => void) =>
            frames.push(callback),
    };
    const rendered = render(
        <Chart.Root document={DOCUMENT} data={data} host={host} layout={layout}>
            <Chart.Plot>
                <Chart.Marks data-layer="all" />
                <Chart.Marks hovered data-layer="hovered" />
            </Chart.Plot>
            <Capture into={into} />
        </Chart.Root>,
    );
    const view = () => {
        const layout = into.current?.engine.get("view").layout;
        if (!layout || !isBufferView(layout)) throw new Error("no buffers");
        return layout as BufferView;
    };
    return { ...rendered, into, view, frames };
}

describe("Chart.Marks on mark buffers", () => {
    it("lists every mark, and makes only the hovered one for the hover layer", () => {
        const { container, into, view } = chart();
        const all = container.querySelectorAll(
            '[data-layer="all"] [data-chart-part="mark"]',
        );
        expect(all).toHaveLength(10);
        const made = view().materialized();
        const mark = view().markOf({ seriesId: "s", index: 4 });
        const shape = mark?.shape;
        if (shape?.type !== "rect") throw new Error("no rect");
        act(() => {
            into.current?.engine.run("hover-at", {
                x: shape.x + shape.width / 2,
                y: shape.y + shape.height / 2,
            });
        });
        const hovered = container.querySelectorAll(
            '[data-layer="hovered"] [data-chart-part="mark"]',
        );
        expect(hovered).toHaveLength(1);
        expect(hovered[0]?.getAttribute("data-index")).toBe("4");
        // the hit, the hover target's mark and its layer: a few marks, never all of them again
        expect(view().materialized() - made).toBeLessThan(10);
    });

    it("follows a zoom with one transform on the layer over the marks drawn at rest", () => {
        const { container, frames, into } = chart();
        const layer = () =>
            container.querySelector('[data-layer="all"]') as Element;
        const first = layer().querySelector('[data-chart-part="mark"]');
        const d = first?.getAttribute("d");
        const svg = container.querySelector(
            '[data-chart-part="plot"]',
        ) as Element;
        fireEvent.wheel(svg, { deltaY: -200, clientX: 500, clientY: 200 });
        act(() => {
            for (const frame of frames.splice(0)) frame(0);
        });
        expect(into.current?.engine.is("zooming")).toBe(true);
        expect(layer().getAttribute("transform")).toMatch(/^matrix\(/);
        // the marks are those drawn at rest
        expect(
            layer()
                .querySelector('[data-chart-part="mark"]')
                ?.getAttribute("d"),
        ).toBe(d);
        expect(
            layer().querySelectorAll('[data-chart-part="mark"]'),
        ).toHaveLength(10);
    });

    it("keeps the picture at rest across a new layout in the same space, not in another", () => {
        // a layout run at every view (a map's level), its buffers new each time
        const space = {};
        const relaid = (shared: boolean): ChartLayout => {
            let runs = 0;
            return {
                ...LAYOUT,
                layoutKey: () => [runs++],
                buffers: (input) => ({
                    ...LAYOUT.buffers(input),
                    ...(shared ? { space } : {}),
                }),
            };
        };
        for (const shared of [true, false]) {
            const { container, frames, into, unmount } = chart(
                [],
                relaid(shared),
            );
            const layer = () =>
                container.querySelector('[data-layer="all"]') as Element;
            const svg = container.querySelector(
                '[data-chart-part="plot"]',
            ) as Element;
            fireEvent.wheel(svg, { deltaY: -200, clientX: 500, clientY: 200 });
            act(() => {
                for (const frame of frames.splice(0)) frame(0);
            });
            expect(into.current?.engine.is("zooming")).toBe(true);
            if (shared) {
                expect(layer().getAttribute("transform")).toMatch(/^matrix\(/);
            } else {
                expect(layer().getAttribute("transform")).toBeNull();
            }
            unmount();
        }
    });
});
