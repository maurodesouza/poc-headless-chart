// @poc/chart/webgl: the WebGL renderer, an opt-in entry like `@poc/chart/canvas` (decision 18).
// The main entry never imports it (tests/webgl/entry.test.ts), so an app that draws SVG or canvas
// never ships it.

// The 3D family (Q8, decisions 48, 49): the orbit camera, the scene layout and its WebGL painter.
export {
    type CameraLimits,
    cameraOf,
    clampCamera,
    createCameraCommands,
    MAX_PITCH,
} from "./camera/camera-commands.ts";
export type { MarkStyle } from "./canvas/create-marks-painter.ts";
export {
    createMarksWebglPainter,
    type MarksWebglPainter,
    type MarksWebglPainterOptions,
    type MarksWebglPaintStats,
} from "./webgl/create-marks-webgl-painter.ts";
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
    type CameraFrame,
    type CameraOptions,
    createCamera,
    eyeOf,
    type SceneCamera,
} from "./webgl/scene/create-camera.ts";
export {
    createSceneLayout,
    type Scene,
    type SceneChartLayout,
    type SceneLayoutOptions,
    type SceneSeries,
} from "./webgl/scene/create-scene-layout.ts";
export {
    createScenePainter,
    type ScenePainter,
    type ScenePainterOptions,
    type ScenePaintStats,
    type SceneStyle,
} from "./webgl/scene/create-scene-painter.ts";
export {
    type GeometryBatch,
    type StreamRange,
    type Tessellation,
    tessellateBuffers,
} from "./webgl/tessellate-buffers.ts";
export {
    type WebglCanvas,
    type WebglHost,
    webglHostOf,
} from "./webgl/webgl-host.ts";
export {
    encodeValues,
    splitValue,
} from "./webgl/webgl-programs.ts";
