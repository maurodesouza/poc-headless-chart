import { describe, expect, it } from "vitest";
import { createScatterIndex } from "../../src/hit/create-scatter-index.ts";
import { createLinearScale } from "../../src/scale/create-linear-scale.ts";
import { createLogScale } from "../../src/scale/create-log-scale.ts";

/** A seeded generator, so a failure replays. */
function seeded(seed: number) {
    let state = seed;
    return () => {
        state = (state * 16807) % 2147483647;
        return state / 2147483647;
    };
}

describe("createScatterIndex", () => {
    it("builds in steps (`prepare`) to the same answers as a build on the first query", () => {
        const next = seeded(3);
        const length = 300_000;
        const x = new Float64Array(length).map(() => next() * 100);
        const y = new Float64Array(length).map(() => next() * 100);
        x[7] = Number.NaN;
        const stepped = createScatterIndex(x, y, length);
        const direct = createScatterIndex(x, y, length);
        let steps = 0;
        // stop at every check: the build advances a slice at a time
        while (!stepped.prepare(() => true)) steps++;
        expect(steps).toBeGreaterThan(3);
        expect(stepped.built).toBe(true);
        expect(direct.built).toBe(false);
        const xScale = createLinearScale({ domain: [0, 100], range: [0, 800] });
        const yScale = createLinearScale({ domain: [0, 100], range: [400, 0] });
        for (let query = 0; query < 200; query++) {
            const px = next() * 800;
            const py = next() * 400;
            expect(stepped.nearest(xScale, yScale, px, py, 24)).toEqual(
                direct.nearest(xScale, yScale, px, py, 24),
            );
        }
        expect(direct.built).toBe(true);
    });

    it("finds the nearest point in pixels, through any zoom of the scales", () => {
        const next = seeded(11);
        const length = 5000;
        const x = new Float64Array(length).map(() => next() * 100);
        const y = new Float64Array(length).map(() => next() * next() * 50);
        const index = createScatterIndex(x, y, length);
        for (const [xDomain, yDomain] of [
            [
                [0, 100],
                [0, 50],
            ],
            [
                [40, 45],
                [0, 50],
            ],
            [
                [10, 12],
                [5, 6],
            ],
        ] as const) {
            const xScale = createLinearScale({
                domain: xDomain,
                range: [0, 800],
            });
            const yScale = createLinearScale({
                domain: yDomain,
                range: [400, 0],
            });
            for (let query = 0; query < 200; query++) {
                const px = next() * 800;
                const py = next() * 400;
                let best = -1;
                let bestDistance = 24 * 24;
                for (let i = 0; i < length; i++) {
                    const dx = xScale.map(x[i] as number) - px;
                    const dy = yScale.map(y[i] as number) - py;
                    const distance = dx * dx + dy * dy;
                    if (distance < bestDistance) {
                        bestDistance = distance;
                        best = i;
                    }
                }
                const hit = index.nearest(xScale, yScale, px, py, 24);
                expect(hit?.index ?? -1).toBe(best);
                if (hit)
                    expect(hit.distance).toBeCloseTo(
                        Math.sqrt(bestDistance),
                        9,
                    );
            }
        }
    });

    it("searches outward from the pointer and still finds the brute force's point: dense cells, a log scale", () => {
        const next = seeded(5);
        const length = 60_000;
        // a dense cluster (hundreds of points a cell) and a sparse cloud
        const x = new Float64Array(length).map((_, i) =>
            i % 3 === 0 ? 1 + next() * 99 : 40 + (next() + next() - 1) * 3,
        );
        const y = new Float64Array(length).map((_, i) =>
            i % 3 === 0 ? next() * 50 : 25 + (next() + next() - 1) * 2,
        );
        const index = createScatterIndex(x, y, length);
        const yScale = createLinearScale({ domain: [0, 50], range: [400, 0] });
        for (const xScale of [
            createLinearScale({ domain: [1, 100], range: [0, 800] }),
            createLinearScale({ domain: [38, 42], range: [0, 800] }),
            createLogScale({ domain: [1, 100], range: [0, 800] }),
        ]) {
            for (let query = 0; query < 150; query++) {
                const px = next() * 800;
                const py = next() * 400;
                let best = -1;
                let bestDistance = 24 * 24;
                for (let i = 0; i < length; i++) {
                    const dx = xScale.map(x[i] as number) - px;
                    const dy = yScale.map(y[i] as number) - py;
                    const distance = dx * dx + dy * dy;
                    if (distance < bestDistance) {
                        bestDistance = distance;
                        best = i;
                    }
                }
                expect(
                    index.nearest(xScale, yScale, px, py, 24)?.index ?? -1,
                ).toBe(best);
            }
        }
    });

    it("is built on the first query only, and never again for a new zoom", () => {
        const index = createScatterIndex(
            new Float64Array([1, 2]),
            new Float64Array([1, 2]),
            2,
        );
        expect(index.built).toBe(false);
        const scale = createLinearScale({ domain: [0, 3], range: [0, 300] });
        index.nearest(scale, scale, 100, 100, 10);
        expect(index.built).toBe(true);
    });

    it("skips gaps, answers nothing far away, and breaks ties by the lower index", () => {
        const index = createScatterIndex(
            new Float64Array([Number.NaN, 5, 5, 9]),
            new Float64Array([5, 5, 5, Number.NaN]),
            4,
        );
        const scale = createLinearScale({ domain: [0, 10], range: [0, 100] });
        expect(index.nearest(scale, scale, 50, 50, 5)?.index).toBe(1);
        expect(index.nearest(scale, scale, 95, 95, 5)).toBeUndefined();
        expect(index.nearest(scale, scale, -500, -500, 5)).toBeUndefined();
    });
});
