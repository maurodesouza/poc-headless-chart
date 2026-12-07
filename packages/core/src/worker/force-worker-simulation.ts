// The page side of the force layout in a worker (Epic H, #42): a `ForceSimulation` whose steps
// run in a worker (`serveForceSimulation`). `step()`, called on the engine's frames, takes the
// last positions the worker sent and asks for the next steps; it never steps on the main thread.
// A pin moves the node here at once (the drag follows the pointer) and in the worker, which warms
// the simulation again. Give it to `createGraphLayout({ simulation: forceWorkerSimulation(port) })`.
import type {
    ForceOptions,
    ForceSimulation,
    ForceSimulationFactory,
} from "../layout/force/create-force-simulation.ts";
import type {
    ForcePositions,
    ToForceWorker,
} from "./serve-force-simulation.ts";
import type { WorkerPort } from "./worker-protocol.ts";

export interface ForceWorkerOptions {
    /** simulation steps the worker runs per frame (default 1) */
    readonly stepsPerFrame?: number;
}

let nextId = 0;

/** A factory of simulations that run in the worker behind `port`. */
export function forceWorkerSimulation(
    port: WorkerPort,
    workerOptions: ForceWorkerOptions = {},
): ForceSimulationFactory {
    const stepsPerFrame = Math.max(1, workerOptions.stepsPerFrame ?? 1);
    return (size, links, options: ForceOptions = {}): ForceSimulation => {
        const id = ++nextId;
        const x = new Float64Array(size);
        const y = new Float64Array(size);
        let alpha = 1;
        // until the first positions arrive, the worker is taken to be moving
        let moving = true;
        let requested = true;
        let moved = 0;
        let arrived: ForcePositions | undefined;
        /** a pin or a reheat sent since the worker last answered: ask for steps again */
        let dirty = false;
        const post = (message: ToForceWorker, transfer?: Transferable[]) =>
            port.postMessage(message, transfer);
        const listener = (event: { readonly data?: unknown }) => {
            const message = event.data as ForcePositions | undefined;
            if (message?.type !== "force-positions" || message.id !== id)
                return;
            arrived = message;
        };
        port.addEventListener("message", listener);
        const source = Float64Array.from(links.source);
        const target = Float64Array.from(links.target);
        post(
            {
                type: "force-start",
                id,
                size,
                source,
                target,
                // only the simulation's own options cross: a layout's may hold functions
                options: {
                    ...(options.idealLength !== undefined
                        ? { idealLength: options.idealLength }
                        : {}),
                    ...(options.theta !== undefined
                        ? { theta: options.theta }
                        : {}),
                    ...(options.ticks !== undefined
                        ? { ticks: options.ticks }
                        : {}),
                },
            },
            [source.buffer, target.buffer],
        );
        // pins kept here, so positions from before a pin reached the worker do not move it back
        const pins = new Map<number, readonly [number, number]>();
        return {
            size,
            x,
            y,
            alpha: () => alpha,
            step() {
                if (arrived) {
                    const message = arrived;
                    arrived = undefined;
                    requested = false;
                    x.set(message.x.subarray(0, size));
                    y.set(message.y.subarray(0, size));
                    for (const [index, [px, py]] of pins) {
                        x[index] = px;
                        y[index] = py;
                    }
                    alpha = message.alpha;
                    moving = message.moving;
                    moved += 1;
                }
                if (!requested && (moving || dirty)) {
                    dirty = false;
                    requested = true;
                    post({ type: "force-next", id, steps: stepsPerFrame });
                }
                return requested || moving;
            },
            pin(index, px, py) {
                if (index < 0 || index >= size) return;
                if (Number.isNaN(px)) pins.delete(index);
                else {
                    pins.set(index, [px, py]);
                    x[index] = px;
                    y[index] = py;
                    moved += 1;
                }
                dirty = true;
                post({ type: "force-pin", id, index, x: px, y: py });
            },
            reheat(value = 0.3) {
                dirty = true;
                post({ type: "force-reheat", id, alpha: value });
            },
            moves: () => moved,
            stop() {
                port.removeEventListener("message", listener);
                post({ type: "force-stop", id });
            },
        };
    };
}
