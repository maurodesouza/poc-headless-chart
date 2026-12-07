// The worker side of the force layout (Epic H, #42): the simulation of `createForceSimulation`
// run in a worker, so the page's main thread never steps it. The page asks for steps once a frame
// (`force-next`), and the worker answers with the positions after them (`force-positions`): the
// worker computes while the page draws, and never runs ahead of the frames that show its steps
// (graphGL's idea, a layout off the main thread with its positions streamed to the painter).
// Its scope is injected (the app's worker script passes `self`), never reached as a global
// (AGENTS.md rule 2).
import {
    createForceSimulation,
    type ForceOptions,
    type ForceSimulation,
} from "../layout/force/create-force-simulation.ts";
import type { WorkerPort } from "./worker-protocol.ts";

/** The page to the force worker. */
export type ToForceWorker =
    | {
          readonly type: "force-start";
          readonly id: number;
          readonly size: number;
          readonly source: Float64Array;
          readonly target: Float64Array;
          readonly options: ForceOptions;
      }
    | {
          readonly type: "force-next";
          readonly id: number;
          readonly steps: number;
      }
    | {
          readonly type: "force-pin";
          readonly id: number;
          readonly index: number;
          readonly x: number;
          readonly y: number;
      }
    | {
          readonly type: "force-reheat";
          readonly id: number;
          readonly alpha: number;
      }
    | { readonly type: "force-stop"; readonly id: number };

/** The force worker to the page: the positions after the steps asked for. */
export interface ForcePositions {
    readonly type: "force-positions";
    readonly id: number;
    readonly x: Float64Array;
    readonly y: Float64Array;
    readonly alpha: number;
    /** false once the simulation is cold (no step moved) */
    readonly moving: boolean;
    /** the steps the worker has run for this simulation so far */
    readonly steps: number;
}

/** Serves force simulations on a worker scope; returns the cleanup. */
export function serveForceSimulation(scope: WorkerPort): () => void {
    const simulations = new Map<
        number,
        { simulation: ForceSimulation; steps: number }
    >();
    const send = (id: number, moving: boolean) => {
        const entry = simulations.get(id);
        if (!entry) return;
        const { simulation } = entry;
        const x = simulation.x.slice();
        const y = simulation.y.slice();
        const message: ForcePositions = {
            type: "force-positions",
            id,
            x,
            y,
            alpha: simulation.alpha(),
            moving,
            steps: entry.steps,
        };
        scope.postMessage(message, [x.buffer, y.buffer]);
    };
    const listener = (event: { readonly data?: unknown }) => {
        const message = event.data as ToForceWorker | undefined;
        switch (message?.type) {
            case "force-start": {
                simulations.set(message.id, {
                    simulation: createForceSimulation(
                        message.size,
                        { source: message.source, target: message.target },
                        message.options,
                    ),
                    steps: 0,
                });
                send(message.id, true);
                return;
            }
            case "force-next": {
                const entry = simulations.get(message.id);
                if (!entry) return;
                let moving = false;
                for (let i = 0; i < Math.max(1, message.steps); i++) {
                    const moved = entry.simulation.step();
                    if (moved) entry.steps += 1;
                    moving = moved || moving;
                }
                send(message.id, moving);
                return;
            }
            case "force-pin":
                simulations
                    .get(message.id)
                    ?.simulation.pin(message.index, message.x, message.y);
                return;
            case "force-reheat":
                simulations.get(message.id)?.simulation.reheat(message.alpha);
                return;
            case "force-stop":
                simulations.delete(message.id);
                return;
        }
    };
    scope.addEventListener("message", listener);
    return () => {
        scope.removeEventListener("message", listener);
        simulations.clear();
    };
}
