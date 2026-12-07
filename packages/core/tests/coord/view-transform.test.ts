import { describe, expect, it } from "vitest";
import {
    affineTransform,
    hasLogSpace,
    identityTransform,
    isStraight,
    logSpaceKey,
    logSpacePlacement,
    logSpaceTransform,
    relativeTransform,
    sameTransform,
    scaleTransform,
    sizeFactor,
} from "../../src/coord/view-transform.ts";
import { createLinearScale } from "../../src/scale/create-linear-scale.ts";
import { createLogScale } from "../../src/scale/create-log-scale.ts";
import { createTimeScale } from "../../src/scale/create-time-scale.ts";

describe("view transforms", () => {
    it("map a linear or time scale straight, a log scale curved", () => {
        const linear = createLinearScale({ domain: [10, 20], range: [100, 0] });
        const time = createTimeScale({ domain: [0, 1000], range: [0, 500] });
        const straight = scaleTransform(time, linear);
        expect(isStraight(straight)).toBe(true);
        expect(straight.x.map(400)).toBeCloseTo(time.map(400));
        expect(straight.y.map(15)).toBeCloseTo(linear.map(15));
        expect(straight.y.invert(straight.y.map(17))).toBeCloseTo(17);
        const log = scaleTransform(
            time,
            createLogScale({ domain: [1, 1000], range: [300, 0] }),
        );
        expect(isStraight(log)).toBe(false);
        expect(log.y.map(10)).toBeCloseTo(200);
        expect(log.y.invert(100)).toBeCloseTo(100);
    });

    it("compare, relate and size", () => {
        const a = affineTransform(2, 10, 2, 20);
        const b = affineTransform(4, -30, 4, 5);
        expect(sameTransform(a, affineTransform(2, 10, 2, 20))).toBe(true);
        expect(sameTransform(a, b)).toBe(false);
        expect(affineTransform(1, 0, 1, 0)).toBe(identityTransform());
        // the picture drawn under `a`, moved to `b`
        const step = relativeTransform(a, b);
        expect(step?.x.map(a.x.map(7))).toBeCloseTo(b.x.map(7));
        expect(step?.y.map(a.y.map(-3))).toBeCloseTo(b.y.map(-3));
        expect(sizeFactor(affineTransform(2, 0, -8, 0))).toBe(4);
    });

    it("maps a log axis as a straight map of its logarithms: placed once, then uniforms", () => {
        const x = createLinearScale({ domain: [0, 10], range: [0, 500] });
        const y = createLogScale({ domain: [1, 1000], range: [300, 0] });
        const transform = scaleTransform(x, y);
        expect(isStraight(transform)).toBe(false);
        expect(hasLogSpace(transform)).toBe(true);
        const place = logSpacePlacement(transform);
        const straight = logSpaceTransform(transform);
        expect(isStraight(straight)).toBe(true);
        for (const value of [1, 3, 10, 500, 1000]) {
            expect(straight.y.map(place.y.map(value))).toBeCloseTo(
                y.map(value),
                9,
            );
        }
        expect(straight.x.map(place.x.map(4))).toBeCloseTo(x.map(4), 9);
        // a zoom keeps the placement (same base), only the straight map moves
        const zoomed = scaleTransform(
            x,
            createLogScale({ domain: [10, 100], range: [300, 0] }),
        );
        expect(logSpaceKey(zoomed)).toBe(logSpaceKey(transform));
        expect(logSpaceTransform(zoomed).y.map(place.y.map(31.6))).toBeCloseTo(
            150,
            0,
        );
    });
});
