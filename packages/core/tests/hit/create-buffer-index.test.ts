import { describe, expect, it } from "vitest";
import {
    affineTransform,
    identityTransform,
    scaleTransform,
} from "../../src/coord/view-transform.ts";
import { createBufferIndex } from "../../src/hit/create-buffer-index.ts";
import { createBufferView } from "../../src/marks/create-buffer-view.ts";
import { marksToBuffers } from "../../src/marks/create-mark-buffers-builder.ts";
import type { Mark } from "../../src/marks/mark.ts";
import { columnAt } from "../../src/marks/mark-buffers.ts";
import { shapeBounds } from "../../src/marks/mark-hit.ts";
import { materializeMark } from "../../src/marks/materialize-mark.ts";
import { createLinearScale } from "../../src/scale/create-linear-scale.ts";
import { createLogScale } from "../../src/scale/create-log-scale.ts";
import { familyViews } from "../fixtures/family-views.ts";
import { referenceView } from "../fixtures/reference-marks.ts";

/** pixels over a view's frame and a margin, every `step`, and at each mark's edges and slop */
function probes(
    view: {
        frame: { x: number; y: number; width: number; height: number };
        marks: readonly Mark[];
    },
    step: number,
) {
    const points: [number, number][] = [];
    for (const mark of view.marks) {
        const [l, t, r, b] = shapeBounds(mark.shape);
        for (const px of [l - 4, l, (l + r) / 2, r, r + 4]) {
            for (const py of [t - 4, t, (t + b) / 2, b, b + 4]) {
                if (Number.isFinite(px + py)) points.push([px, py]);
            }
        }
    }
    const { x, y, width, height } = view.frame;
    for (let py = y - 20; py <= y + height + 20; py += step) {
        for (let px = x - 20; px <= x + width + 20; px += step) {
            points.push([px, py]);
        }
    }
    return points;
}

const id = (mark: Mark | null) =>
    mark
        ? `${mark.seriesId}/${mark.index}/${mark.part ?? ""}/${mark.shape.type}`
        : null;

describe("the spatial index over buffers", () => {
    it("answers every hit as mark-hit does over the marks, on every family", () => {
        for (const { name, view, slop } of familyViews()) {
            const reference = referenceView({
                marks: view.marks,
                frame: view.frame,
                slop,
            });
            const buffered = createBufferView({
                buffers: marksToBuffers(view.marks),
                frame: view.frame,
                slop,
            });
            let hits = 0;
            for (const [px, py] of probes(view, 5)) {
                const expected = reference.hit(px, py);
                if (expected) hits++;
                expect(id(buffered.hit(px, py)), `${name} at ${px},${py}`).toBe(
                    id(expected),
                );
            }
            expect(hits, name).toBeGreaterThan(0);
        }
    });

    it("answers through a transform as over the transformed marks", () => {
        for (const { name, view, slop } of familyViews()) {
            const buffers = marksToBuffers(view.marks);
            const transform = affineTransform(1.7, -40, 1.7, 25);
            const moved = buffers.runs.flatMap((run) =>
                Array.from({ length: run.length }, (_, i) =>
                    materializeMark(buffers, run, i, transform),
                ),
            );
            const reference = referenceView({
                marks: moved,
                frame: view.frame,
                slop,
            });
            const buffered = createBufferView({
                buffers,
                frame: view.frame,
                slop,
            }).withTransform(transform);
            for (const [px, py] of probes(view, 6)) {
                expect(id(buffered.hit(px, py)), `${name} at ${px},${py}`).toBe(
                    id(reference.hit(px, py)),
                );
            }
        }
    });

    it("hits arcs as drawn under axes of unequal scales (a radius by the size factor)", () => {
        for (const { name, view, slop } of familyViews()) {
            const buffers = marksToBuffers(view.marks);
            const transform = affineTransform(3, -400, 0.5, 60);
            const moved = buffers.runs.flatMap((run) =>
                Array.from({ length: run.length }, (_, i) =>
                    materializeMark(buffers, run, i, transform),
                ),
            );
            const reference = referenceView({
                marks: moved,
                frame: view.frame,
                slop,
            });
            const buffered = createBufferView({
                buffers,
                frame: view.frame,
                slop,
            }).withTransform(transform);
            const frame = {
                ...view.frame,
                x: transform.x.map(view.frame.x),
                y: transform.y.map(view.frame.y),
                width: view.frame.width * 3,
                height: view.frame.height * 0.5,
            };
            for (const [px, py] of probes({ frame, marks: moved }, 9)) {
                expect(id(buffered.hit(px, py)), `${name} at ${px},${py}`).toBe(
                    id(reference.hit(px, py)),
                );
            }
            // a box: every arc whose drawn bounds meet it
            const index = createBufferIndex(buffers);
            const box = [
                frame.x + frame.width * 0.2,
                frame.y + frame.height * 0.3,
                frame.x + frame.width * 0.6,
                frame.y + frame.height * 0.7,
            ] as const;
            const found = new Set(
                index.inBox(...box, transform).map((ref) => ref.order),
            );
            moved.forEach((mark, order) => {
                if (mark.shape.type !== "arc") return;
                const { cx, cy, outerRadius: r } = mark.shape;
                const meets =
                    cx + r >= box[0] &&
                    cx - r <= box[2] &&
                    cy + r >= box[1] &&
                    cy - r <= box[3];
                expect(found.has(order), `${name} arc ${order}`).toBe(meets);
            });
        }
    });

    it("leaves out the marks that answer no hit, as the family's own view", () => {
        const stats = familyViews().find(
            (entry) => entry.name === "candlestick",
        );
        if (!stats) throw new Error();
        const buffers = marksToBuffers(stats.view.marks);
        const buffered = createBufferView({
            buffers,
            frame: stats.view.frame,
            slop: stats.slop,
            hittable: (run, i) =>
                buffers.parts[columnAt(run.part, i) - 1] !== "volume",
        });
        for (const [px, py] of probes(stats.view, 3)) {
            expect(id(buffered.hit(px, py))).toBe(id(stats.view.hit(px, py)));
        }
    });

    it("finds the marks in a pixel box as a scan of their bounds does", () => {
        for (const { name, view } of familyViews()) {
            const buffers = marksToBuffers(view.marks);
            const index = createBufferIndex(buffers);
            const transform = identityTransform();
            const { x, y, width, height } = view.frame;
            const box = [
                x + width * 0.2,
                y + height * 0.3,
                x + width * 0.6,
                y + height * 0.7,
            ] as const;
            const found = index
                .inBox(...box, transform)
                .map((ref) => ref.order);
            const expected = view.marks.flatMap((mark, order) => {
                const [l, t, r, b] = shapeBounds(mark.shape);
                if (!Number.isFinite(l + t + r + b)) return [];
                return r >= box[0] && l <= box[2] && b >= box[1] && t <= box[3]
                    ? [order]
                    : [];
            });
            expect(found, name).toEqual(expected);
        }
    });

    it("maps a pixel back through a curved (log) axis", () => {
        const marks: Mark[] = [1, 10, 100, 1000].map((value, index) => ({
            seriesId: "s",
            index,
            shape: { type: "circle", cx: index * 10, cy: value, r: 3 },
            x: index * 10,
            y: value,
            value,
        }));
        const buffers = marksToBuffers(marks);
        const transform = scaleTransform(
            createLinearScale({ domain: [0, 30], range: [0, 300] }),
            createLogScale({ domain: [1, 1000], range: [300, 0] }),
        );
        const view = createBufferView({
            buffers,
            transform,
            frame: {
                x: 0,
                y: 0,
                width: 300,
                height: 300,
                cx: 150,
                cy: 150,
                radius: 150,
                innerRadius: 0,
            },
        });
        expect(view.hit(100, 200)?.index).toBe(1);
        expect(view.hit(201, 101)?.index).toBe(2);
        expect(view.hit(150, 150)).toBeNull();
    });
});

describe("a point's mark in a buffer view", () => {
    const circles = (
        series: number,
        index: number | Float64Array,
        length: number,
    ) =>
        Object.freeze({
            kind: "circle" as const,
            length,
            series,
            index,
            anchorX: 0,
            anchorY: 0,
            value: 0,
            part: 0,
            cx: Float64Array.from({ length }, (_, i) => i),
            cy: 0,
            r: 1,
        });

    it("is the point's first mark in drawing order, on every family", () => {
        for (const { name, view } of familyViews()) {
            const buffered = createBufferView({
                buffers: marksToBuffers(view.marks),
                frame: view.frame,
            });
            for (const mark of view.marks) {
                const first = view.marks.find(
                    (other) =>
                        other.seriesId === mark.seriesId &&
                        other.index === mark.index,
                );
                expect(
                    id(buffered.markOf(mark) ?? null),
                    `${name} ${mark.seriesId}/${mark.index}`,
                ).toBe(id(first ?? null));
            }
            expect(
                buffered.markOf({ seriesId: "none", index: 0 }),
            ).toBeUndefined();
        }
    });

    it("answers runs of consecutive indexes by arithmetic, after an earlier listed run", () => {
        const buffers = Object.freeze({
            // series 0: points 5 and 7 listed first; then points 0..9 in a run of their own
            runs: Object.freeze([
                circles(0, Float64Array.of(7, 5), 2),
                circles(0, 0, 10),
                circles(1, 3, 4),
            ]),
            seriesIds: Object.freeze(["a", "b"]),
            parts: Object.freeze([]),
            count: 16,
        });
        const view = createBufferView({
            buffers,
            frame: {
                x: 0,
                y: 0,
                width: 100,
                height: 100,
                cx: 50,
                cy: 50,
                radius: 50,
                innerRadius: 0,
            },
        });
        const where = (seriesId: string, index: number) => {
            const mark = view.markOf({ seriesId, index });
            return mark ? [mark.seriesId, mark.index, mark.shape] : undefined;
        };
        // the listed run's marks come first: point 7 is its mark 0 (cx 0), point 5 its mark 1
        expect(where("a", 7)?.[2]).toMatchObject({ cx: 0 });
        expect(where("a", 5)?.[2]).toMatchObject({ cx: 1 });
        expect(where("a", 6)?.[2]).toMatchObject({ cx: 6 });
        expect(where("a", 10)).toBeUndefined();
        expect(where("a", 2.5)).toBeUndefined();
        expect(where("b", 2)).toBeUndefined();
        expect(where("b", 3)?.[2]).toMatchObject({ cx: 0 });
        expect(where("b", 6)?.[2]).toMatchObject({ cx: 3 });
        expect(where("b", 7)).toBeUndefined();
    });
});
