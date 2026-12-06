// @poc/chart-react/worker: the worker painter's part, an opt-in entry mirroring the core's
// `@poc/chart/worker` (decision 18). The main, canvas and WebGL entries never import it
// (tests/worker-entry.test.ts).
export * from "@poc/chart/worker";
export {
    ChartWorkerCanvas,
    type ChartWorkerCanvasProps,
    type ChartWorkerCanvasState,
} from "./worker/chart-worker-canvas.tsx";
