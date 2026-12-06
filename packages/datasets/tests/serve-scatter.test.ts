// The scatter worker's protocol (Epic E, decision 60), with the worker and its page joined in
// memory: the same series as `clusteredScatter` split by category, the worker terminated once
// they arrive or once it fails.
import { describe, expect, it } from "vitest";
import {
    clusteredScatter,
    requestScatter,
    type ScatterScope,
    type ScatterWorker,
    scatterSeries,
    serveScatter,
} from "../src/index.ts";

/** A worker and its scope joined in memory; `fail` raises the worker's error instead. */
function joined(fail = false) {
    const listeners = new Map<string, ((event: unknown) => void)[]>();
    let terminated = 0;
    const scope = {
        onmessage: null,
        postMessage: (data: unknown) => {
            for (const listener of listeners.get("message") ?? []) {
                listener({ data });
            }
        },
    } as unknown as ScatterScope;
    serveScatter(scope, () => 0);
    const worker: ScatterWorker = {
        addEventListener: (type: string, listener: (event: never) => void) => {
            listeners.set(type, [
                ...(listeners.get(type) ?? []),
                listener as (event: unknown) => void,
            ]);
        },
        postMessage: (message) => {
            if (fail) {
                for (const listener of listeners.get("error") ?? []) {
                    listener(new Error("boom"));
                }
                return;
            }
            (
                scope as unknown as {
                    onmessage: (event: { data: unknown }) => void;
                }
            ).onmessage({ data: message });
        },
        terminate: () => {
            terminated += 1;
        },
    };
    return { worker, terminated: () => terminated };
}

describe("the scatter worker", () => {
    it("answers with the same series as the main thread's, and is terminated", async () => {
        const { worker, terminated } = joined();
        const options = { points: 3_000, clusters: 3, seed: 3 };
        const reply = await requestScatter(worker, options);
        const direct = scatterSeries(clusteredScatter(options), 3);
        expect(reply.series.map((entry) => [...entry.x])).toEqual(
            direct.map((entry) => [...entry.x]),
        );
        expect(terminated()).toBe(1);
    });

    it("rejects and terminates the worker when it fails", async () => {
        const { worker, terminated } = joined(true);
        await expect(
            requestScatter(worker, { points: 10, clusters: 1, seed: 1 }),
        ).rejects.toThrow("scatter worker failed");
        expect(terminated()).toBe(1);
    });
});
