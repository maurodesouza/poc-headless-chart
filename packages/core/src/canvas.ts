// @poc/chart/canvas: the canvas renderer, an opt-in entry (Fragiola core-and-adapters.md,
// "Optional features ship as opt-in subpath entries"). The main entry never imports it
// (tests/canvas/entry.test.ts), so an app that draws only SVG never ships it.

export { type BackingStore, backingStore } from "./canvas/backing-store.ts";
export {
    type CanvasDrawingContext,
    type CanvasHost,
    canvasHostOf,
    type OffPageCanvas,
    type TokenSource,
} from "./canvas/canvas-host.ts";
export {
    type CanvasPainter,
    type CanvasPainterOptions,
    createCanvasPainter,
    type PainterAction,
    type PainterActionMap,
    type PainterCanvas,
    type PainterGetMap,
    type PaintFunction,
    type PaintMark,
    type PaintState,
    type PaintStats,
    paintMark,
} from "./canvas/create-canvas-painter.ts";
export {
    buffersOfView,
    createMarksPainter,
    type MarkStyle,
    type MarksPainter,
    type MarksPainterOptions,
    type MarksPaintStats,
    type OverlayReason,
    paintMarks,
} from "./canvas/create-marks-painter.ts";
export {
    type BufferLooks,
    type BufferPaintStats,
    type PaintBuffersOptions,
    paintBuffers,
    resolveLooks,
} from "./canvas/paint-buffers.ts";
export {
    circleMask,
    type PointMask,
    parseCanvasColor,
    type RasterRegion,
    type Rgba,
    rasterDensity,
    rasterMask,
    rasterSquares,
} from "./canvas/raster-points.ts";
export {
    type ChartTokens,
    type PointShape,
    readChartTokens,
    type SeriesTokens,
    TOKEN_NAMES,
} from "./canvas/read-chart-tokens.ts";
export { type TraceContext, traceMark } from "./canvas/trace-mark.ts";
