import { describe, expect, it } from "vitest";
import { createBandScale } from "../../src/scale/create-band-scale.ts";
import { createLinearScale } from "../../src/scale/create-linear-scale.ts";
import { createTimeScale } from "../../src/scale/create-time-scale.ts";

describe("createLinearScale", () => {
    it("maps and inverts, round trip", () => {
        const scale = createLinearScale({ domain: [10, 110], range: [0, 500] });
        expect(scale.map(10)).toBe(0);
        expect(scale.map(60)).toBe(250);
        expect(scale.map(110)).toBe(500);
        for (const value of [-30, 0, 12.5, 77.7, 300]) {
            expect(scale.invert(scale.map(value))).toBeCloseTo(value, 9);
        }
    });

    it("works with a reversed range (a y axis, or right to left)", () => {
        const scale = createLinearScale({ domain: [0, 100], range: [300, 0] });
        expect(scale.map(0)).toBe(300);
        expect(scale.map(100)).toBe(0);
        expect(scale.invert(75)).toBe(75);
    });

    it("clamps to the range when asked", () => {
        const scale = createLinearScale({
            domain: [0, 10],
            range: [0, 100],
            clamp: true,
        });
        expect(scale.map(-5)).toBe(0);
        expect(scale.map(20)).toBe(100);
        expect(scale.invert(150)).toBe(10);
        expect(
            createLinearScale({ domain: [0, 10], range: [0, 100] }).map(20),
        ).toBe(200);
    });

    it("maps a zero-width domain to the middle", () => {
        const scale = createLinearScale({ domain: [5, 5], range: [0, 100] });
        expect(scale.map(5)).toBe(50);
        expect(scale.map(900)).toBe(50);
    });

    it("nices the domain outward to tick steps", () => {
        expect(
            createLinearScale({ domain: [0.13, 9.72], range: [0, 1] }).nice(10)
                .domain,
        ).toEqual([0, 10]);
        expect(
            createLinearScale({ domain: [-23, 87], range: [0, 1] }).nice(5)
                .domain,
        ).toEqual([-40, 100]);
        // reversed domains stay reversed
        expect(
            createLinearScale({ domain: [97, 3], range: [0, 1] }).nice(10)
                .domain,
        ).toEqual([100, 0]);
    });
});

describe("createTimeScale", () => {
    it("maps instants linearly and round trips", () => {
        const start = Date.UTC(2026, 0, 1);
        const end = Date.UTC(2026, 0, 2);
        const scale = createTimeScale({
            domain: [start, end],
            range: [0, 240],
        });
        expect(scale.map(start + 3_600_000)).toBe(10);
        expect(scale.invert(120)).toBe(start + 12 * 3_600_000);
        expect(scale.timeZone).toBe("UTC");
    });

    it("nices the domain to the tick interval's boundaries", () => {
        const scale = createTimeScale({
            domain: [Date.UTC(2026, 2, 3, 7, 40), Date.UTC(2026, 2, 9, 15, 5)],
            range: [0, 600],
        }).nice(6);
        expect(scale.domain).toEqual([
            Date.UTC(2026, 2, 3),
            Date.UTC(2026, 2, 10),
        ]);
    });
});

describe("createBandScale", () => {
    const domain = ["a", "b", "c", "d"];

    it("lays out equal bands with no padding", () => {
        const scale = createBandScale({ domain, range: [0, 400] });
        expect(scale.step).toBe(100);
        expect(scale.bandwidth).toBe(100);
        expect(domain.map(scale.map)).toEqual([0, 100, 200, 300]);
    });

    it("applies inner and outer padding, centred", () => {
        const scale = createBandScale({
            domain,
            range: [0, 400],
            paddingInner: 0.2,
            paddingOuter: 0.5,
        });
        // n - inner + 2 × outer = 4.8 steps
        expect(scale.step).toBeCloseTo(400 / 4.8, 9);
        expect(scale.bandwidth).toBeCloseTo(scale.step * 0.8, 9);
        // first band after half a step of outer padding
        expect(scale.map("a")).toBeCloseTo(scale.step * 0.5, 9);
        // symmetric: the last band ends half a step (plus the inner gap) before the range's end
        const lastEnd = scale.map("d") + scale.bandwidth;
        expect(400 - lastEnd).toBeCloseTo(scale.map("a"), 9);
        expect(scale.map("x")).toBeNaN();
    });

    it("finds the band under a pixel, not the padding", () => {
        const scale = createBandScale({
            domain,
            range: [0, 400],
            paddingInner: 0.5,
        });
        expect(scale.indexAt(scale.map("b") + 1)).toBe(1);
        expect(scale.indexAt(scale.map("b") + scale.bandwidth + 1)).toBe(-1);
        expect(scale.indexAt(-10)).toBe(-1);
    });

    it("mirrors on a reversed range (right to left)", () => {
        const ltr = createBandScale({ domain, range: [0, 400] });
        const rtl = createBandScale({ domain, range: [400, 0] });
        for (const category of domain) {
            expect(rtl.map(category)).toBe(
                400 - ltr.map(category) - ltr.bandwidth,
            );
        }
        expect(rtl.indexAt(rtl.map("a") + 1)).toBe(0);
    });
});
