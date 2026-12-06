// `candles-1m` in uPlot 1.6 (canvas): uPlot has no candlestick series, so the bars are drawn in
// its `draw` hook on its own context, one bar per bar when they fit and per pixel column (the
// column's open, high, low, close) when they do not, with the volume at the bottom. The wheel
// zoom and drag pan are written here, as on the line baseline. Written from uPlot's documented
// hooks and scales; nothing here is copied into packages/*.
import { ohlcBars } from "@poc/datasets";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import { chartFrame } from "../kit/chart-frame.ts";
import { probe } from "../kit/probe.ts";

const WHEEL_SPEED = 0.0015;

export function candlesUplot(root: HTMLElement, count = 1_000_000): void {
    const container = chartFrame(
        root,
        `uPlot: candles-${count >= 1_000_000 ? `${count / 1_000_000}m` : count}`,
    );
    const bars = ohlcBars({ bars: count, seed: 5 });
    const { open, high, low, volume } = bars.fields;
    const close = bars.y;
    const xMin = 0;
    const xMax = count - 1;

    const draw = (u: uPlot) => {
        const ctx = u.ctx;
        const min = Math.max(0, Math.floor(u.scales.x?.min ?? 0));
        const max = Math.min(
            count - 1,
            Math.ceil(u.scales.x?.max ?? count - 1),
        );
        const { left, top, width, height } = u.bbox;
        const columns = Math.max(1, Math.floor(width / (3 * devicePixelRatio)));
        const span = max - min + 1;
        const per = Math.max(1, Math.ceil(span / columns));
        const step = width / Math.ceil(span / per);
        let topVolume = 0;
        const agg: number[][] = [];
        for (let start = min; start <= max; start += per) {
            const end = Math.min(max, start + per - 1);
            let h = -Infinity;
            let l = Infinity;
            let v = 0;
            for (let i = start; i <= end; i++) {
                if ((high[i] as number) > h) h = high[i] as number;
                if ((low[i] as number) < l) l = low[i] as number;
                v += volume[i] as number;
            }
            topVolume = Math.max(topVolume, v);
            agg.push([
                start,
                open[start] as number,
                h,
                l,
                close[end] as number,
                v,
            ]);
        }
        ctx.save();
        ctx.beginPath();
        ctx.rect(left, top, width, height);
        ctx.clip();
        agg.forEach(([, o, h, l, c, v], k) => {
            const x = left + (k + 0.5) * step;
            const rising = (c as number) >= (o as number);
            ctx.fillStyle = ctx.strokeStyle = rising ? "#059669" : "#db2777";
            const yo = u.valToPos(o as number, "y", true);
            const yc = u.valToPos(c as number, "y", true);
            ctx.beginPath();
            ctx.moveTo(x, u.valToPos(h as number, "y", true));
            ctx.lineTo(x, u.valToPos(l as number, "y", true));
            ctx.stroke();
            const w = Math.max(1, step * 0.7);
            ctx.fillRect(
                x - w / 2,
                Math.min(yo, yc),
                w,
                Math.max(1, Math.abs(yc - yo)),
            );
            const vh = ((v as number) / topVolume) * height * 0.2;
            ctx.globalAlpha = 0.35;
            ctx.fillRect(x - w / 2, top + height - vh, w, vh);
            ctx.globalAlpha = 1;
        });
        ctx.restore();
    };

    const plot = new uPlot(
        {
            width: 992,
            height: 420,
            legend: { show: false },
            cursor: { drag: { x: false, y: false } },
            scales: {
                x: { time: false },
                y: {
                    auto: true,
                    range: (u) => {
                        const min = Math.max(
                            0,
                            Math.floor(u.scales.x?.min ?? 0),
                        );
                        const max = Math.min(
                            count - 1,
                            Math.ceil(u.scales.x?.max ?? count - 1),
                        );
                        let h = -Infinity;
                        let l = Infinity;
                        for (let i = min; i <= max; i++) {
                            if ((high[i] as number) > h) h = high[i] as number;
                            if ((low[i] as number) < l) l = low[i] as number;
                        }
                        return [l - (h - l) * 0.25, h];
                    },
                },
            },
            series: [
                {},
                {
                    label: "close",
                    stroke: "transparent",
                    points: { show: false },
                },
            ],
            hooks: { draw: [draw] },
        },
        [bars.x, close],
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
        const span = Math.max(20, Math.min(max - min, xMax - xMin));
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
