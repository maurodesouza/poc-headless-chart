// @poc/chart-react/webgl: the WebGL renderer's part, an opt-in entry mirroring the core's
// `@poc/chart/webgl` (decision 18). The main and canvas entries never import it
// (tests/webgl-entry.test.ts).
export * from "@poc/chart/webgl";
export {
    ChartMarksWebgl,
    type ChartMarksWebglProps,
    type ChartMarksWebglState,
} from "./webgl/chart-marks-webgl.tsx";
export {
    ChartScene,
    type ChartSceneProps,
    type ChartSceneState,
} from "./webgl/chart-scene.tsx";
export {
    ChartWebgl,
    type ChartWebglProps,
    type ChartWebglState,
} from "./webgl/chart-webgl.tsx";
