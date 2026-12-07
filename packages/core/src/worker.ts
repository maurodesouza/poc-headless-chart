// @poc/chart/worker: the worker painter, an opt-in entry like `@poc/chart/canvas` (decision 18).
// The page side (`createWorkerPainter`) and the worker side (`serveWorkerPainter`, called by the
// app's worker script with its `self`); the force layout's simulation in a worker
// (`forceWorkerSimulation` on the page, `serveForceSimulation` in the worker). The main entry never imports it (tests/worker/entry.test.ts).
export {
    createWorkerPainter,
    type WorkerCanvas,
    type WorkerPainter,
    type WorkerPainterAction,
    type WorkerPainterActionMap,
    type WorkerPainterGetMap,
    type WorkerPainterOptions,
    type WorkerPaintStats,
} from "./worker/create-worker-painter.ts";
export {
    type ForceWorkerOptions,
    forceWorkerSimulation,
} from "./worker/force-worker-simulation.ts";
export {
    type ForcePositions,
    serveForceSimulation,
    type ToForceWorker,
} from "./worker/serve-force-simulation.ts";
export {
    type ServeWorkerPainterOptions,
    serveWorkerPainter,
} from "./worker/serve-worker-painter.ts";
export { type WorkerPainterHost, workerHostOf } from "./worker/worker-host.ts";
export type {
    ToWorker,
    WorkerFrame,
    WorkerLayer,
    WorkerPainted,
    WorkerPort,
} from "./worker/worker-protocol.ts";
