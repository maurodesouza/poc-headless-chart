// `scatter-300k` in uPlot 1.6 (canvas): faceted mode (`mode: 2`, its documented scatter mode),
// six series of points drawn by `uPlot.paths.points`, the cursor's hover. uPlot has no wheel zoom
// or drag pan of its own: they are written here, as in the line baseline, on `setScale`, batched
// per frame.
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import { chartFrame } from "../kit/chart-frame.ts";
import { clusters } from "../kit/clusters.ts";
import { probe } from "../kit/probe.ts";

/** A wheel notch of 100 zooms by e^(100 × this), as the Fragiola engine. */
const WHEEL_SPEED = 0.0015;

export function scatterUplot(root: HTMLElement, points = 300_000): void {
    const container = chartFrame(
        root,
        `uPlot: scatter-${points === 300_000 ? "300k" : `${points / 1_000_000}m`}`,
    );
    const data = clusters.create(points);
    let xMin = Number.POSITIVE_INFINITY;
    let xMax = Number.NEGATIVE_INFINITY;
    for (const cluster of data) {
        for (const value of cluster.x) {
            if (value < xMin) xMin = value;
            if (value > xMax) xMax = value;
        }
    }
    const plot = new uPlot(
        {
            mode: 2,
            width: 992,
            height: 420,
            legend: { show: true, live: false },
            cursor: { drag: { x: false, y: false } },
            scales: { x: { time: false } },
            series: [
                {},
                ...clusters.names.map((name, index) => ({
                    label: name,
                    stroke: clusters.colors[index],
                    fill: clusters.colors[index],
                    paths: uPlot.paths.points?.(),
                    points: { show: true, size: 2, space: 0 },
                })),
            ],
        },
        [null, ...data.map((cluster) => [cluster.x, cluster.y])] as never,
        container,
    );
    probe.firstRender();

    let pending: { min: number; max: number } | undefined;
    let frame = 0;
    const apply = (range: { min: number; max: number }) => {
        pending = range;
        if (frame) return;
        frame = requestAnimationFrame(() => {
            frame = 0;
            if (pending) plot.setScale("x", pending);
            pending = undefined;
        });
    };
    const current = () =>
        pending ?? {
            min: plot.scales.x?.min ?? xMin,
            max: plot.scales.x?.max ?? xMax,
        };
    const clamp = (min: number, max: number) => {
        const span = Math.min(max - min, xMax - xMin);
        const from = Math.min(Math.max(min, xMin), xMax - span);
        return { min: from, max: from + span };
    };
    const over = plot.over;
    over.addEventListener(
        "wheel",
        (event) => {
            event.preventDefault();
            const { min, max } = current();
            const rect = over.getBoundingClientRect();
            const at =
                min + ((event.clientX - rect.left) / rect.width) * (max - min);
            const factor = Math.exp(event.deltaY * WHEEL_SPEED);
            apply(clamp(at - (at - min) * factor, at + (max - at) * factor));
        },
        { passive: false },
    );
    let drag: { x: number; min: number; max: number } | undefined;
    over.addEventListener("pointerdown", (event) => {
        const { min, max } = current();
        drag = { x: event.clientX, min, max };
        over.setPointerCapture(event.pointerId);
    });
    over.addEventListener("pointermove", (event) => {
        if (!drag) return;
        const perPixel =
            (drag.max - drag.min) / over.getBoundingClientRect().width;
        const shift = -(event.clientX - drag.x) * perPixel;
        apply(clamp(drag.min + shift, drag.max + shift));
    });
    const end = () => {
        drag = undefined;
    };
    over.addEventListener("pointerup", end);
    over.addEventListener("pointercancel", end);
}
