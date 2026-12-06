// Clustered scatter data made in a worker (Epic E, #27): generating 10 M points is the app's
// cost, not the chart's, so the playground and the baseline both make it off the main thread,
// through this one module, and hand the chart (or ECharts) the finished series. The page measures
// the round trip as `poc:dataset`.
import {
    type ClusteredScatterOptions,
    clusteredScatter,
} from "./clustered-scatter.ts";
import { type ScatterSeries, scatterSeries } from "./scatter-series.ts";

/** The series, one per cluster, and the worker's generation time. */
export interface ScatterReply {
    readonly series: readonly ScatterSeries[];
    /** generation and split inside the worker, ms */
    readonly ms: number;
}

/** The worker's global scope, as far as this module uses it. */
export interface ScatterScope {
    onmessage: ((event: { data: ClusteredScatterOptions }) => void) | null;
    postMessage(message: ScatterReply, transfer: ArrayBuffer[]): void;
}

/** The page's side of the worker. */
export interface ScatterWorker {
    addEventListener(
        type: "message",
        listener: (event: { readonly data: unknown }) => void,
    ): void;
    addEventListener(
        type: "error" | "messageerror",
        listener: (event: unknown) => void,
    ): void;
    postMessage(message: ClusteredScatterOptions): void;
    terminate(): void;
}

/** Serves scatter requests in a worker: `serveScatter(self, () => performance.now())`. */
export function serveScatter(scope: ScatterScope, now: () => number): void {
    scope.onmessage = (event) => {
        const started = now();
        const series = scatterSeries(
            clusteredScatter(event.data),
            event.data.clusters,
        );
        scope.postMessage(
            { series, ms: now() - started },
            series.flatMap((entry) => [
                entry.x.buffer as ArrayBuffer,
                entry.y.buffer as ArrayBuffer,
            ]),
        );
    };
}

/**
 * Asks a worker for clustered scatter series; the worker is terminated once they arrive, or when
 * it fails (the promise rejects then).
 */
export function requestScatter(
    worker: ScatterWorker,
    options: ClusteredScatterOptions,
): Promise<ScatterReply> {
    return new Promise((resolve, reject) => {
        worker.addEventListener("message", (event) => {
            worker.terminate();
            resolve(event.data as ScatterReply);
        });
        const fail = (event: unknown) => {
            worker.terminate();
            reject(new Error("the scatter worker failed", { cause: event }));
        };
        worker.addEventListener("error", fail);
        worker.addEventListener("messageerror", fail);
        worker.postMessage(options);
    });
}
