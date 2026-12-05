// @poc/chart/webgl: the WebGL renderer, an opt-in entry like `@poc/chart/canvas` (decision 18).
// The main entry never imports it (tests/webgl/entry.test.ts), so an app that draws SVG or canvas
// never ships it.
export {
    createWebglPainter,
    type WebglPainter,
    type WebglPainterAction,
    type WebglPainterActionMap,
    type WebglPainterGetMap,
    type WebglPainterOptions,
    type WebglPaintStats,
} from "./webgl/create-webgl-painter.ts";
export {
    type WebglCanvas,
    type WebglHost,
    webglHostOf,
} from "./webgl/webgl-host.ts";
export {
    encodeValues,
    splitValue,
} from "./webgl/webgl-programs.ts";
