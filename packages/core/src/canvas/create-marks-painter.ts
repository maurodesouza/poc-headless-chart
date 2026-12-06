// The canvas renderer of a layout's marks (a 5 000-node network, a 100 000-cell heatmap, a map's
// points): the engine's layout view drawn on a canvas under the SVG overlay, which keeps the
// hovered, selected and focused marks, the guides and the text. Framework-free, like the series
// painter: it subscribes to the engine and paints in the listener. The look comes from the app's
// `style` function (a fill, a stroke and its width, per mark); marks of the same look are drawn
// with one path, so a style function that returns few distinct looks paints fast.
import type { ChartEngine } from "../engine/chart-engine.ts";
import type { LayoutView } from "../marks/create-layout-view.ts";
import type { Mark } from "../marks/mark.ts";
import { backingStore } from "./backing-store.ts";
import { type CanvasHost, canvasHostOf } from "./canvas-host.ts";
import type { PainterCanvas } from "./create-canvas-painter.ts";
import { traceMark } from "./trace-mark.ts";

/** A mark's look; absent fill or stroke: not filled or not stroked. */
export interface MarkStyle {
    readonly fill?: string;
    readonly stroke?: string;
    readonly lineWidth?: number;
    readonly opacity?: number;
}

export interface MarksPainterOptions {
    readonly engine: ChartEngine;
    readonly canvas: PainterCanvas;
    /** a mark's look, or null to skip it; keep the returned objects few (they key the batches) */
    readonly style: (mark: Mark) => MarkStyle | null;
    readonly host?: CanvasHost;
}

export interface MarksPaintStats {
    readonly paints: number;
    readonly marks: number;
    /** paths drawn: one per run of marks of the same look */
    readonly batches: number;
    readonly paintMs: number;
}

export interface MarksPainter {
    /** paints now (a new style function's looks) */
    repaint(): void;
    setStyle(style: MarksPainterOptions["style"]): void;
    stats(): MarksPaintStats;
    destroy(): void;
}

/** marks per path at most: a path of tens of thousands of subpaths fills far slower than many */
const PATH_CHUNK = 256;

/**
 * Paints marks on a context in CSS pixels; consecutive marks of the same look share a path, in
 * chunks. A polygon (rings with holes) is filled alone, even-odd; the other shapes share a path
 * filled non-zero, so overlapping marks of one look never cancel out.
 */
export function paintMarks(
    context: CanvasRenderingContext2D,
    marks: readonly Mark[],
    style: (mark: Mark) => MarkStyle | null,
): number {
    let batches = 0;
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
        batches += 1;
        open = false;
        traced = 0;
    };
    for (const mark of marks) {
        const look = style(mark);
        if (!look) continue;
        const polygon = mark.shape.type === "polygon";
        if (
            look !== current ||
            polygon ||
            rule === "evenodd" ||
            traced >= PATH_CHUNK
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
    return batches;
}

export function createMarksPainter(options: MarksPainterOptions): MarksPainter {
    const { engine, canvas } = options;
    const host = options.host ?? canvasHostOf(canvas);
    let style = options.style;
    let last: LayoutView | undefined;
    let lastSize = "";
    let stats: MarksPaintStats = {
        paints: 0,
        marks: 0,
        batches: 0,
        paintMs: 0,
    };

    const paint = (force: boolean) => {
        const view = engine.get("view");
        const layout = view.layout;
        const store = backingStore(view.width, view.height, host.pixelRatio());
        const size = `${store.width}x${store.height}`;
        if (!force && layout === last && size === lastSize) return;
        const started = host.now();
        last = layout;
        if (size !== lastSize) {
            canvas.width = store.width;
            canvas.height = store.height;
            lastSize = size;
        }
        const context = canvas.getContext("2d");
        if (!context) return;
        context.setTransform(1, 0, 0, 1, 0, 0);
        context.clearRect(0, 0, store.width, store.height);
        if (!layout) return;
        context.setTransform(store.scaleX, 0, 0, store.scaleY, 0, 0);
        context.lineJoin = "round";
        context.lineCap = "round";
        const batches = paintMarks(context, layout.marks, style);
        stats = {
            paints: stats.paints + 1,
            marks: layout.marks.length,
            batches,
            paintMs: host.now() - started,
        };
    };

    const stopEngine = engine.subscribe((change) => {
        if (change === "view") paint(false);
    });
    let frame: number | undefined;
    const schedule = () => {
        frame ??= host.requestFrame(() => {
            frame = undefined;
            paint(true);
        });
    };
    const stopRatio = host.observePixelRatio(schedule);
    paint(true);

    return {
        repaint: () => paint(true),
        setStyle(next) {
            style = next;
            paint(true);
        },
        stats: () => stats,
        destroy() {
            stopEngine();
            stopRatio();
            if (frame !== undefined) host.cancelFrame(frame);
        },
    };
}
