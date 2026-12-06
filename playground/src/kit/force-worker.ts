// The worker of the force layout (`graph-5k`): it runs the graph's simulation off the main thread.
import { serveForceSimulation } from "@poc/chart/worker";

serveForceSimulation(
    self as unknown as Parameters<typeof serveForceSimulation>[0],
);
