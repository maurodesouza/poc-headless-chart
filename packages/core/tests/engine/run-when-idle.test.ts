import { describe, expect, it } from "vitest";
import type { IdleBudget } from "../../src/engine/chart-host.ts";
import { type IdleHost, runWhenIdle } from "../../src/engine/run-when-idle.ts";

function idleHost() {
    const frames: ((time: number) => void)[] = [];
    const idles: ((budget: IdleBudget) => void)[] = [];
    const host: IdleHost = {
        now: () => 0,
        requestFrame: (callback) => frames.push(callback),
        cancelFrame: () => undefined,
        requestIdle: (callback) => idles.push(callback),
        cancelIdle: () => undefined,
    };
    return {
        host,
        frame: () => {
            for (const callback of frames.splice(0)) callback(0);
        },
        idle: (remaining = 50) => {
            for (const callback of idles.splice(0))
                callback({ timeRemaining: () => remaining });
        },
        pendingIdles: () => idles.length,
    };
}

describe("runWhenIdle", () => {
    it("waits for the next frame before its first idle slice", () => {
        const fake = idleHost();
        let slices = 0;
        runWhenIdle(fake.host, () => {
            slices += 1;
            return slices === 2;
        });
        // an idle period before the next frame runs nothing
        expect(fake.pendingIdles()).toBe(0);
        fake.frame();
        expect(slices).toBe(0);
        fake.idle();
        expect(slices).toBe(1);
        // an idle page: the next slice in the next idle period, no frame between
        fake.idle();
        expect(slices).toBe(2);
        expect(fake.pendingIdles()).toBe(0);
    });

    it("runs one slice per frame while the page produces frames", () => {
        const fake = idleHost();
        let slices = 0;
        runWhenIdle(fake.host, () => {
            slices += 1;
            return slices === 3;
        });
        fake.frame();
        // the end of a frame: a short idle period
        fake.idle(8);
        expect(slices).toBe(1);
        // no second slice in the same frame
        expect(fake.pendingIdles()).toBe(0);
        fake.idle(8);
        expect(slices).toBe(1);
        fake.frame();
        fake.idle(8);
        expect(slices).toBe(2);
        fake.frame();
        fake.idle(8);
        expect(slices).toBe(3);
    });

    it("runs nothing once cancelled before the frame", () => {
        const fake = idleHost();
        let slices = 0;
        const cancel = runWhenIdle(fake.host, () => {
            slices += 1;
            return true;
        });
        cancel();
        fake.frame();
        fake.idle();
        expect(slices).toBe(0);
    });
});
