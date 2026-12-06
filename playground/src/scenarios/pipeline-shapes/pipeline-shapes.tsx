// Epic G (#39): one mark of every shape kind of the render pipeline (arc, rect, circle, polygon
// with a hole, polyline, ribbon, candle and OHLC bar, box), laid out as mark buffers in data space
// on two linear axes, so a wheel zoom or a drag pan is a transform step over the same buffers.
// The same marks are drawn by one renderer at a time, for the e2e pixel test to compare each with
// the direct paint of the materialized marks (the path every family took before the pipeline):
// - `?renderer=canvas` (default): `ChartMarksCanvas`, the buffer painter;
// - `?renderer=webgl`: `ChartMarksWebgl`;
// - `?renderer=svg`: `Chart.Marks`, one path per mark;
// - `?renderer=direct`: every mark materialized and painted one by one with `traceMark`
//   (`paintDirect` below, the Mark[] path the library dropped in Epic H).
// A polygon's holes are even-odd on the canvas and in WebGL; the SVG marks say so in their class.
// `?kind=<shape>` draws that shape kind alone; `?points=<n>` adds a field of n small points, so a
// gesture step is past its budget and draws a sample (the gesture check of #39).
import {
    type BufferLayout,
    Chart,
    type ChartDocument,
    type ChartLayout,
    cartesianTransform,
    createChartData,
    createMarkBuffersBuilder,
    type Mark,
    useChartLayout,
    useChartView,
} from "@poc/chart-react";
import {
    ChartMarksCanvas,
    type MarkStyle,
    traceMark,
} from "@poc/chart-react/canvas";
import { ChartMarksWebgl } from "@poc/chart-react/webgl";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { FrameProbe } from "../../kit/frame-probe.tsx";
import type { ProbedPainter } from "../../kit/probe.ts";

const PARAMS = new URLSearchParams(window.location.search);

/**
 * The direct paint: each mark traced in drawing order, a run of one look batched into a path of
 * at most 256 traces, a polygon alone in its path and filled even-odd (as the buffer painter).
 */
function paintDirect(
    context: CanvasRenderingContext2D,
    marks: readonly Mark[],
) {
    let current: MarkStyle | null = null;
    let open = false;
    let traced = 0;
    let rule: CanvasFillRule = "nonzero";
    const flush = () => {
        if (!open || !current) return;
        context.globalAlpha = current.opacity ?? 1;
        if (current.fill) {
            context.fillStyle = current.fill;
            context.fill(rule);
        }
        if (current.stroke) {
            context.strokeStyle = current.stroke;
            context.lineWidth = current.lineWidth ?? 1;
            context.stroke();
        }
        open = false;
        traced = 0;
    };
    for (const mark of marks) {
        const look = markStyle(mark);
        if (!look) continue;
        const polygon = mark.shape.type === "polygon";
        if (
            look !== current ||
            polygon ||
            rule === "evenodd" ||
            traced >= 256
        ) {
            flush();
            current = look;
        }
        if (!open) {
            context.beginPath();
            open = true;
            rule = polygon ? "evenodd" : "nonzero";
        }
        traceMark(context, mark.shape);
        traced += 1;
    }
    flush();
    context.globalAlpha = 1;
}
const RENDERER = PARAMS.get("renderer") ?? "canvas";
const KIND = PARAMS.get("kind");
const POINTS = Number(PARAMS.get("points") ?? 0);

const INSETS = { top: 16, bottom: 16, start: 16, end: 16 };
const WIDTH = 600;
const HEIGHT = 340;

const DOCUMENT: ChartDocument = {
    version: 1,
    axes: [
        { id: "x", dimension: "x", scale: "linear" },
        { id: "y", dimension: "y", scale: "linear" },
    ],
    series: [{ id: "shapes", kind: "box", xAxisId: "x", yAxisId: "y" }],
};

const data = createChartData();
data.set("shapes", { x: Float64Array.of(0), y: Float64Array.of(0) });

/** A small seeded generator, so every run lays out the same field. */
function random(seed: number) {
    let state = seed >>> 0;
    return () => {
        state = (state * 1664525 + 1013904223) >>> 0;
        return state / 2 ** 32;
    };
}

/** One mark of every shape kind (and the field of points), in data space. */
function shapeBuffers() {
    const builder = createMarkBuffersBuilder();
    builder.mark("shapes", 0, 150, 100, 0).arc(120, 120, 30, 80, 0.3, 2.2);
    builder.mark("shapes", 1, 230, 85, 1).rect(200, 40, 60, 90);
    builder.mark("shapes", 2, 300, 200, 2).circle(300, 200, 6);
    builder
        .mark("shapes", 3, 370, 55, 3)
        .polygon([
            Float64Array.of(320, 40, 420, 40, 420, 140, 320, 140),
            Float64Array.of(350, 70, 390, 70, 390, 110, 350, 110),
        ]);
    builder
        .mark("shapes", 4, 120, 220, 4)
        .polyline(Float64Array.of(40, 260, 120, 220, 200, 280, 260, 240), 3);
    builder.mark("shapes", 5, 360, 290, 5).ribbon(280, 260, 440, 320, 20);
    builder
        .mark("shapes", 6, 467, 90, 6)
        .candle(460, 14, 120, 60, 200, 90, "candle");
    builder
        .mark("shapes", 7, 497, 140, 7)
        .candle(490, 14, 90, 50, 180, 140, "ohlc");
    builder.mark("shapes", 8, 535, 170, 8).box(520, 30, 240, 200, 170, 140, 90);
    const next = random(7);
    for (let i = 0; i < POINTS; i++) {
        const x = next() * WIDTH;
        const y = next() * HEIGHT;
        builder.mark("points", i, x, y, i).circle(x, y, 1.5);
    }
    return builder.finish();
}

const LAYOUT: ChartLayout = {
    family: "pipeline-shapes",
    buffers: ({ plot }): BufferLayout => ({
        buffers: shapeBuffers(),
        frame: { ...plot, cx: 0, cy: 0, radius: 0, innerRadius: 0 },
    }),
    transform: ({ axisBy }) => cartesianTransform(axisBy, "x", "y"),
    extent: (axisId) => (axisId === "x" ? [0, WIDTH] : [0, HEIGHT]),
};

/** Opaque looks, so every renderer's ink is the same colour. */
const FILL: MarkStyle = { fill: "#ff0000", stroke: "#ff0000", lineWidth: 2 };
const LINE: MarkStyle = { stroke: "#ff0000", lineWidth: 3 };
const POINT: MarkStyle = { fill: "#ff0000" };

const shown = (mark: Mark) =>
    mark.seriesId === "points"
        ? KIND === null
        : KIND === null || mark.shape.type === KIND;

const markStyle = (mark: Mark): MarkStyle | null => {
    if (!shown(mark)) return null;
    if (mark.seriesId === "points") return POINT;
    return mark.shape.type === "polyline" ? LINE : FILL;
};

const svgMark = (mark: Mark) =>
    shown(mark) ? (
        <Chart.Mark
            key={`${mark.seriesId}-${mark.index}`}
            mark={mark}
            className={
                mark.seriesId === "points"
                    ? "fill-[#ff0000]"
                    : mark.shape.type === "polyline"
                      ? "fill-none stroke-[#ff0000] stroke-3 [stroke-linecap:round] [stroke-linejoin:round]"
                      : "fill-[#ff0000] stroke-[#ff0000] stroke-2 [fill-rule:evenodd] [stroke-linecap:round] [stroke-linejoin:round]"
            }
        />
    ) : null;

/** The reference: every mark materialized at the view's transform and painted one by one. */
function DirectCanvas() {
    const view = useChartView();
    const layout = useChartLayout();
    const canvas = useRef<HTMLCanvasElement | null>(null);
    useEffect(() => {
        const element = canvas.current;
        const context = element?.getContext("2d");
        if (!element || !context || !layout) return;
        const ratio = window.devicePixelRatio || 1;
        element.width = Math.round(view.width * ratio);
        element.height = Math.round(view.height * ratio);
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        context.lineJoin = "round";
        context.lineCap = "round";
        paintDirect(context, layout.marks);
    }, [view, layout]);
    return (
        <canvas
            ref={canvas}
            aria-hidden
            data-chart-part="marks-direct"
            className="pointer-events-none absolute inset-0 h-full w-full"
        />
    );
}

export default function PipelineShapes() {
    const painter = useRef<{
        stats(): { paints: number; paintMs: number; pending?: boolean };
        repaint(): void;
    } | null>(null);
    const keep = useCallback((value: typeof painter.current) => {
        painter.current = value;
    }, []);
    // the harness reads `paint-stats` and runs `repaint`, as on the series painters
    const probed = useMemo(
        () => ({
            get current(): ProbedPainter | null {
                const current = painter.current;
                return current
                    ? {
                          get: () => current.stats(),
                          run: () => current.repaint(),
                      }
                    : null;
            },
        }),
        [],
    );
    return (
        <Chart.Root
            document={DOCUMENT}
            data={data}
            layout={LAYOUT}
            insets={INSETS}
            data-testid="chart"
            data-renderer={RENDERER}
            className="relative h-[360px] w-full select-none rounded-lg border border-line bg-[#ffffff]"
        >
            {RENDERER === "canvas" ? (
                <ChartMarksCanvas markStyle={markStyle} painterRef={keep} />
            ) : null}
            {RENDERER === "webgl" ? (
                <ChartMarksWebgl markStyle={markStyle} painterRef={keep} />
            ) : null}
            {RENDERER === "direct" ? <DirectCanvas /> : null}
            <Chart.Plot className="cursor-crosshair">
                {RENDERER === "svg" ? (
                    <Chart.Marks>{svgMark}</Chart.Marks>
                ) : null}
            </Chart.Plot>
            <FrameProbe painter={probed} />
        </Chart.Root>
    );
}
