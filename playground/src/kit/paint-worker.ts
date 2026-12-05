// The worker of the worker painter (`scatter-1m-worker`): it serves the canvas the page hands it.
import { serveWorkerPainter } from "@poc/chart-react/worker";

serveWorkerPainter(
    self as unknown as Parameters<typeof serveWorkerPainter>[0],
    {
        now: () => performance.now(),
    },
);
