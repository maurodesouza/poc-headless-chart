import { describe, expect, it } from "vitest";
import { linearTickStep, linearTicks } from "../../src/tick/linear-ticks.ts";

describe("linearTicks", () => {
    it("uses 1-2-5 steps for about the target count", () => {
        expect(linearTicks(0, 10, 10)).toEqual([
            0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
        ]);
        expect(linearTicks(0, 10, 5)).toEqual([0, 2, 4, 6, 8, 10]);
        expect(linearTicks(0, 10, 2)).toEqual([0, 5, 10]);
        expect(linearTicks(-23, 87, 5)).toEqual([-20, 0, 20, 40, 60, 80]);
        for (const [start, end, count] of [
            [0, 1, 10],
            [3, 1234, 7],
            [-0.004, 0.017, 6],
            [1e9, 1e9 + 5000, 4],
        ] as const) {
            const step = linearTickStep(start, end, count);
            const mantissa = step / 10 ** Math.floor(Math.log10(step));
            expect([1, 2, 5, 10]).toContain(Math.round(mantissa * 1e9) / 1e9);
        }
    });

    it("keeps decimal values exact", () => {
        expect(linearTicks(0, 1, 10)).toEqual([
            0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1,
        ]);
        expect(linearTicks(0.1, 0.35, 5)).toEqual([
            0.1, 0.15, 0.2, 0.25, 0.3, 0.35,
        ]);
    });

    it("stays inside the domain, ascending, whatever its direction", () => {
        expect(linearTicks(10, 0, 5)).toEqual([0, 2, 4, 6, 8, 10]);
        const ticks = linearTicks(0.13, 9.72, 10);
        expect(ticks[0]).toBeGreaterThanOrEqual(0.13);
        expect(ticks.at(-1)).toBeLessThanOrEqual(9.72);
    });

    it("handles degenerate domains", () => {
        expect(linearTicks(5, 5, 10)).toEqual([5]);
        expect(linearTicks(0, Number.NaN, 10)).toEqual([]);
        expect(linearTicks(0, 10, 0)).toEqual([]);
    });
});
