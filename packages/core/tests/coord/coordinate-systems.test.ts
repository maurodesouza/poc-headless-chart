import { describe, expect, it } from "vitest";
import { createCartesian } from "../../src/coord/create-cartesian.ts";
import { createPolar } from "../../src/coord/create-polar.ts";
import { createBandScale } from "../../src/scale/create-band-scale.ts";
import { createLinearScale } from "../../src/scale/create-linear-scale.ts";

describe("createCartesian", () => {
    it("projects through its two scales and inverts back", () => {
        const system = createCartesian(
            createLinearScale({ domain: [0, 10], range: [0, 100] }),
            createLinearScale({ domain: [0, 1], range: [50, 0] }),
        );
        expect(system.kind).toBe("cartesian");
        expect(system.project(5, 0.5)).toEqual([50, 25]);
        expect(system.invert(50, 25)).toEqual([5, 0.5]);
    });

    it("maps a band to its middle and inverts outside the bands to null", () => {
        const system = createCartesian(
            createBandScale({ domain: ["a", "b"], range: [0, 100] }),
            createLinearScale({ domain: [0, 1], range: [100, 0] }),
        );
        expect(system.project(1, 0)).toEqual([75, 100]);
        expect(system.invert(10, 50)?.[0]).toBe(0);
        expect(system.invert(-5, 50)).toBeNull();
    });
});

describe("createPolar", () => {
    const polar = createPolar({
        cx: 100,
        cy: 100,
        angle: { domain: [0, 4], range: [0, Math.PI * 2] },
        radius: { domain: [0, 10], range: [0, 50] },
    });

    it("puts angle 0 at 12 o'clock and turns clockwise", () => {
        const [x0, y0] = polar.project(0, 10);
        expect(x0).toBeCloseTo(100);
        expect(y0).toBeCloseTo(50);
        const [x1, y1] = polar.project(1, 10);
        expect(x1).toBeCloseTo(150);
        expect(y1).toBeCloseTo(100);
    });

    it("inverts a pixel to its angle and radius values", () => {
        const [a, r] = polar.invert(100, 130) ?? [Number.NaN, Number.NaN];
        expect(a).toBeCloseTo(2);
        expect(r).toBeCloseTo(6);
    });

    it("clamps the radius and refuses angles outside a partial sweep", () => {
        expect(polar.radiusOf(20)).toBe(50);
        const half = createPolar({
            cx: 0,
            cy: 0,
            angle: { domain: [0, 1], range: [0, Math.PI] },
            radius: { domain: [0, 1], range: [0, 10] },
        });
        // 9 o'clock is outside a sweep from 12 to 6 o'clock
        expect(half.invert(-5, 0)).toBeNull();
        expect(half.angleValueOf(Math.PI / 2)).toBeCloseTo(0.5);
    });

    it("a square-root radius makes area follow the value", () => {
        const rose = createPolar({
            cx: 0,
            cy: 0,
            angle: { domain: [0, 1], range: [0, 1] },
            radius: { domain: [0, 100], range: [0, 10], kind: "sqrt" },
        });
        expect(rose.radiusOf(25)).toBeCloseTo(5);
        expect(rose.radiusValueOf(5)).toBeCloseTo(25);
    });
});
