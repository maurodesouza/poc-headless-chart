// Q3: one series drawn twice, on the canvas (red, token mode) and in SVG over it (blue, the same
// width), so the e2e alignment test can show either layer alone and compare where their strokes
// fall, pixel by pixel, at rest, zoomed and mid-zoom (the canvas' preview), at DPR 1 and 2
// (docs/plan.md, Q3). With `?renderer=webgl` the red layer is the WebGL painter's instead, for the
// same test at rest and zoomed. Wheel zoom and drag pan as in every chart.
import { Chart, type ChartDocument, createChartData } from "@poc/chart-react";
import { ChartCanvas } from "@poc/chart-react/canvas";
import { ChartWebgl } from "@poc/chart-react/webgl";
import { randomWalk } from "@poc/datasets";
import { useRef, useState } from "react";
import { FrameProbe } from "../../kit/frame-probe.tsx";
import type { ProbedPainter } from "../../kit/probe.ts";

const INSETS = { top: 16, bottom: 16, start: 16, end: 16 };

const DOCUMENT: ChartDocument = {
    version: 1,
    axes: [
        { id: "x", dimension: "x", scale: "linear" },
        { id: "y", dimension: "y", scale: "linear" },
    ],
    series: [{ id: "walk", kind: "line", xAxisId: "x", yAxisId: "y" }],
};

/** 5 000 points: downsampled on the plot, exact when zoomed in. */
function createData() {
    const data = createChartData();
    const [walk] = randomWalk({ points: 5000, series: 1, seed: 11 });
    if (walk) {
        data.set("walk", {
            x: new Float64Array(walk.x.length).map((_, i) => i),
            y: walk.y,
        });
    }
    return data;
}

const data = createData();

type Shown = "both" | "canvas" | "svg";

const drawLine = () => (
    <Chart.Line className="fill-none stroke-[#0000ff] stroke-2 [stroke-linecap:round] [stroke-linejoin:round]" />
);

export default function HybridAlignment() {
    const [shown, setShown] = useState<Shown>("both");
    const painter = useRef<ProbedPainter | null>(null);
    const keep = (value: ProbedPainter | null) => {
        painter.current = value;
    };
    const webgl =
        new URLSearchParams(window.location.search).get("renderer") === "webgl";
    const layerClassName = `[--chart-color:#ff0000] [--chart-line-width:2] ${
        shown === "svg" ? "invisible" : ""
    }`;
    return (
        <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2 text-sm">
                <span className="text-muted">Show:</span>
                {(["both", "canvas", "svg"] as const).map((value) => (
                    <button
                        key={value}
                        type="button"
                        data-testid={`show-${value}`}
                        aria-pressed={shown === value}
                        onClick={() => setShown(value)}
                        className="rounded-md border border-line bg-base px-2 py-1 focus-visible:outline-2 focus-visible:outline-ring aria-pressed:bg-soft"
                    >
                        {value === "both"
                            ? "Both"
                            : value === "canvas"
                              ? "Canvas (red)"
                              : "SVG (blue)"}
                    </button>
                ))}
            </div>
            <Chart.Root
                document={DOCUMENT}
                data={data}
                insets={INSETS}
                data-testid="chart"
                data-renderer={webgl ? "webgl" : "canvas"}
                className="h-[360px] w-full select-none rounded-lg border border-line bg-[#ffffff]"
            >
                {webgl ? (
                    <ChartWebgl painterRef={keep} className={layerClassName} />
                ) : (
                    <ChartCanvas painterRef={keep} className={layerClassName} />
                )}
                <Chart.Plot className="cursor-crosshair">
                    <Chart.Series
                        className={shown === "canvas" ? "invisible" : ""}
                    >
                        {drawLine}
                    </Chart.Series>
                </Chart.Plot>
                <FrameProbe painter={painter} />
            </Chart.Root>
        </div>
    );
}
