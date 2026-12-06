import { describe, expect, it } from "vitest";
import { createLogScale } from "../../src/scale/create-log-scale.ts";
import { createSequentialScale } from "../../src/scale/create-sequential-scale.ts";

describe("createLogScale", () => {
    it("maps equal ratios to equal distances and inverts", () => {
        const scale = createLogScale({ domain: [1, 1000], range: [0, 300] });
        expect(scale.map(1)).toBeCloseTo(0);
        expect(scale.map(10)).toBeCloseTo(100);
        expect(scale.map(100)).toBeCloseTo(200);
        expect(scale.invert(150)).toBeCloseTo(10 ** 1.5);
        expect(scale.map(0)).toBeNaN();
        expect(scale.map(-5)).toBeNaN();
    });

    it("ticks at powers (with 2 and 5 over few decades) and nices to whole decades", () => {
        expect(
            createLogScale({ domain: [1, 1e6], range: [0, 1] }).ticks(10),
        ).toEqual([1, 10, 100, 1e3, 1e4, 1e5, 1e6]);
        expect(
            createLogScale({ domain: [1, 100], range: [0, 1] }).ticks(10),
        ).toEqual([1, 2, 5, 10, 20, 50, 100]);
        expect(
            createLogScale({ domain: [3, 700], range: [0, 1] }).nice().domain,
        ).toEqual([1, 1000]);
        const negative = createLogScale({
            domain: [-100, -1],
            range: [0, 100],
        });
        expect(negative.map(-10)).toBeCloseTo(50);
        expect(negative.ticks(10)).toEqual([-100, -50, -20, -10, -5, -2, -1]);
    });
});

describe("createSequentialScale", () => {
    it("places values on tones and steps, clamped; missing values have none", () => {
        const scale = createSequentialScale({ domain: [0, 90], steps: 9 });
        expect(scale.tone(45)).toBeCloseTo(0.5);
        expect(scale.step(0)).toBe(0);
        expect(scale.step(89.9)).toBe(8);
        expect(scale.step(90)).toBe(8);
        expect(scale.step(500)).toBe(8);
        expect(scale.step(-3)).toBe(0);
        expect(scale.step(Number.NaN)).toBe(-1);
        expect(scale.bounds(1)).toEqual([10, 20]);
    });

    it("spreads skewed values by square root or log", () => {
        const sqrt = createSequentialScale({ domain: [0, 100], curve: "sqrt" });
        expect(sqrt.tone(25)).toBeCloseTo(0.5);
        const log = createSequentialScale({
            domain: [1, 10_000],
            curve: "log",
        });
        expect(log.tone(100)).toBeCloseTo(0.5);
        expect(log.bounds(0)[0]).toBeCloseTo(1);
    });
});
