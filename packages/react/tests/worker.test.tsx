// ChartWorkerCanvas hands its canvas to a worker once: Strict Mode's detach and re-attach of the
// same element keeps the painter (a canvas transfers once), and an unmount stops the worker.
import { act, cleanup, render } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Chart } from "../src/index.ts";
import {
    ChartWorkerCanvas,
    type WorkerPainterHost,
    type WorkerPort,
} from "../src/worker.ts";
import { createData, fakeHost, LINES } from "./fixtures/chart.tsx";

afterEach(() => {
    cleanup();
    Reflect.deleteProperty(
        HTMLCanvasElement.prototype,
        "transferControlToOffscreen",
    );
    vi.restoreAllMocks();
    vi.useRealTimers();
});

const host: WorkerPainterHost = {
    requestFrame: () => 1,
    cancelFrame: () => {},
    now: () => 0,
    pixelRatio: () => 1,
    observePixelRatio: () => () => {},
    observeTheme: () => () => {},
    readStyle: () => ({ getPropertyValue: () => "" }),
    parseColor: () => [0, 0, 0, 255],
};

/** Counts transfers, started and stopped workers. */
function workers() {
    const counts = { transfers: 0, started: 0, stopped: 0 };
    // jsdom has no OffscreenCanvas: the transfer is recorded, the worker never paints
    Object.defineProperty(
        HTMLCanvasElement.prototype,
        "transferControlToOffscreen",
        {
            configurable: true,
            value: () => {
                counts.transfers++;
                return {} as OffscreenCanvas;
            },
        },
    );
    const worker = (): WorkerPort => {
        counts.started++;
        return {
            postMessage: () => {},
            addEventListener: () => {},
            removeEventListener: () => {},
            terminate: () => {
                counts.stopped++;
            },
        };
    };
    return { counts, worker };
}

describe("ChartWorkerCanvas (@poc/chart-react/worker)", () => {
    it("keeps its painter across Strict Mode's re-attach, and stops the worker on unmount", () => {
        vi.useFakeTimers();
        const { counts, worker } = workers();
        const data = createData();
        const { unmount } = render(
            <React.StrictMode>
                <Chart.Root document={LINES} data={data} host={fakeHost()}>
                    <ChartWorkerCanvas worker={worker} host={host} />
                </Chart.Root>
            </React.StrictMode>,
        );
        act(() => {
            vi.runAllTimers();
        });
        expect(counts).toEqual({ transfers: 1, started: 1, stopped: 0 });
        unmount();
        act(() => {
            vi.runAllTimers();
        });
        expect(counts).toEqual({ transfers: 1, started: 1, stopped: 1 });
    });
});
