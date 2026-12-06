import { describe, expect, it } from "vitest";
import {
    createScatterIndex,
    SAMPLE_GROUP_FLOOR,
    sampleLevelOf,
} from "../../src/hit/create-scatter-index.ts";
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

    it("answers a range query with the cells that hold every point of the box (Epic F)", () => {
        const next = seeded(17);
        const length = 100_000;
        const x = new Float64Array(length).map(() => next() * 100);
        const y = new Float64Array(length).map(() => next() * next() * 50);
        const index = createScatterIndex(x, y, length);
        expect(index.cells).toBeUndefined();
        index.prepare(() => false);
        const cells = index.cells;
        if (!cells) throw new Error("no cells");
        for (const [x0, x1, y0, y1] of [
            [0, 100, 0, 50],
            [40, 45, 10, 12],
            [99.5, 120, -5, 0.5],
        ] as const) {
            const box = index.cellsIn(x1, x0, y0, y1);
            if (!box) throw new Error("no box");
            const found = new Set<number>();
            for (let row = box.fromRow; row <= box.toRow; row++) {
                const from =
                    cells.cellStart[row * cells.columns + box.fromColumn];
                const to =
                    cells.cellStart[row * cells.columns + box.toColumn + 1];
                for (let k = from as number; k < (to as number); k++) {
                    found.add(cells.entries[k] as number);
                }
            }
            expect(index.countIn(box)).toBe(found.size);
            // a superset of the box's points
            for (let i = 0; i < length; i++) {
                const inside =
                    (x[i] as number) >= x0 &&
                    (x[i] as number) <= x1 &&
                    (y[i] as number) >= y0 &&
                    (y[i] as number) <= y1;
                if (inside) expect(found.has(i)).toBe(true);
            }
        }
        expect(index.cellsIn(200, 300, 0, 50)).toBeUndefined();
        expect(index.cellsIn(Number.NaN, 10, 0, 50)).toBeUndefined();
    });

    it("gives each point a fixed sample level, half of them each level up", () => {
        const counts = new Array(32).fill(0) as number[];
        const n = 1 << 20;
        for (let i = 0; i < n; i++) {
            const level = sampleLevelOf(i);
            counts[level] = (counts[level] as number) + 1;
            if (i < 1000) expect(sampleLevelOf(i)).toBe(level);
        }
        // P(level ≥ k) = 2^-k, within a few percent at these counts
        for (let k = 1; k <= 8; k++) {
            let atLeast = 0;
            for (let j = k; j < 32; j++) atLeast += counts[j] as number;
            expect(atLeast / (n / 2 ** k)).toBeGreaterThan(0.95);
            expect(atLeast / (n / 2 ** k)).toBeLessThan(1.05);
        }
        // unrelated to the order: the first and the second half sample alike
        let first = 0;
        let second = 0;
        for (let i = 0; i < n; i++) {
            if (sampleLevelOf(i) >= 4) {
                if (i < n / 2) first++;
                else second++;
            }
        }
        expect(Math.abs(first - second) / (first + second)).toBeLessThan(0.02);
    });

    it("puts each cell's points in sample order, in steps, without changing an answer", () => {
        const next = seeded(23);
        const length = 200_000;
        // a dense cluster: cells of many points (the counting sort) and of few (insertion)
        const x = new Float64Array(length).map((_, i) =>
            i % 3 === 0 ? 50 + next() * 0.5 : next() * 100,
        );
        const y = new Float64Array(length).map((_, i) =>
            i % 3 === 0 ? 20 + next() * 0.5 : next() * 50,
        );
        const sampled = createScatterIndex(x, y, length);
        const plain = createScatterIndex(x, y, length);
        let steps = 0;
        while (!sampled.prepareSample(() => true)) steps++;
        expect(steps).toBeGreaterThan(3);
        expect(sampled.sampled).toBe(true);
        const cells = sampled.cells;
        if (!cells?.topLevel) throw new Error("no sample order");
        const total = cells.columns * cells.rows;
        let largest = 0;
        for (let cell = 0; cell < total; cell++) {
            const from = cells.cellStart[cell] as number;
            const to = cells.cellStart[cell + 1] as number;
            largest = Math.max(largest, to - from);
            if (to > from) {
                expect(cells.topLevel[cell]).toBe(
                    sampleLevelOf(cells.entries[from] as number),
                );
            }
            for (let k = from + 1; k < to; k++) {
                const a = cells.entries[k - 1] as number;
                const b = cells.entries[k] as number;
                const la = sampleLevelOf(a);
                const lb = sampleLevelOf(b);
                expect(la > lb || (la === lb && a < b)).toBe(true);
            }
        }
        expect(largest).toBeGreaterThan(24);
        const xScale = createLinearScale({ domain: [0, 100], range: [0, 800] });
        const yScale = createLinearScale({ domain: [0, 50], range: [400, 0] });
        for (let query = 0; query < 200; query++) {
            const px = query === 0 ? 400 : next() * 800;
            const py = query === 0 ? 240 : next() * 400;
            expect(sampled.nearest(xScale, yScale, px, py, 24)).toEqual(
                plain.nearest(xScale, yScale, px, py, 24),
            );
        }
    });

    it("keeps the points of the higher levels in level groups, by column, with their values", () => {
        const next = seeded(29);
        const length = 150_000;
        const x = new Float64Array(length).map(() => next() * 100);
        const y = new Float64Array(length).map(() => next() * 50);
        const index = createScatterIndex(x, y, length);
        while (!index.prepareSample(() => true));
        const groups = index.cells?.sample;
        if (!groups) throw new Error("no groups");
        // every point of level FLOOR or more, once, in its level's group
        const expected = new Map<string, number>();
        for (let i = 0; i < length; i++) {
            const level = sampleLevelOf(i);
            if (level < SAMPLE_GROUP_FLOOR) continue;
            const key = `${level}:${x[i]}:${y[i]}`;
            expected.set(key, (expected.get(key) ?? 0) + 1);
        }
        let seen = 0;
        for (let j = SAMPLE_GROUP_FLOOR; j <= 31; j++) {
            const from = groups.start[j] as number;
            const to = groups.start[j + 1] as number;
            for (let k = from; k < to; k++) {
                if (k > from) {
                    expect(groups.column[k]).toBeGreaterThanOrEqual(
                        groups.column[k - 1] as number,
                    );
                }
                const key = `${j}:${groups.x[k]}:${groups.y[k]}`;
                expect(expected.get(key)).toBeGreaterThan(0);
                expected.set(key, (expected.get(key) as number) - 1);
                seen++;
            }
        }
        expect(groups.start[SAMPLE_GROUP_FLOOR]).toBe(0);
        expect(seen).toBe(groups.x.length);
        expect([...expected.values()].every((left) => left === 0)).toBe(true);
        // about one point in 2^FLOOR
        expect(seen / (length / 2 ** SAMPLE_GROUP_FLOOR)).toBeGreaterThan(0.9);
        expect(seen / (length / 2 ** SAMPLE_GROUP_FLOOR)).toBeLessThan(1.1);
    });
});
