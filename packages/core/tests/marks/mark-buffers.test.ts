import { describe, expect, it } from "vitest";
import { affineTransform } from "../../src/coord/view-transform.ts";
import {
    createMarkBuffersBuilder,
    marksToBuffers,
} from "../../src/marks/create-mark-buffers-builder.ts";
import { columnAt, runOffsets } from "../../src/marks/mark-buffers.ts";
import {
    createMarkCursor,
    materializeMark,
    shapeAt,
} from "../../src/marks/materialize-mark.ts";
import { everyShapeMarks, familyViews } from "../fixtures/family-views.ts";

describe("mark buffers", () => {
    it("hold every family's marks and give them back as the same objects", () => {
        for (const { name, view } of familyViews()) {
            expect(view.marks.length, name).toBeGreaterThan(0);
            const buffers = marksToBuffers(view.marks);
            expect(buffers.count, name).toBe(view.marks.length);
            const back = buffers.runs.flatMap((run) =>
                Array.from({ length: run.length }, (_, i) =>
                    materializeMark(buffers, run, i),
                ),
            );
            expect(back, name).toEqual(view.marks);
        }
    });

    it("keep one run per kind and optional values, in drawing order", () => {
        const buffers = marksToBuffers(everyShapeMarks());
        expect(buffers.runs.map((run) => run.kind)).toEqual([
            "arc",
            "rect",
            "circle",
            "polygon",
            "polyline",
            "ribbon",
            "candle",
            "box",
            "circle",
        ]);
        expect(Array.from(runOffsets(buffers))).toEqual([
            0, 1, 2, 3, 4, 5, 6, 8, 9, 10,
        ]);
        expect(buffers.parts).toEqual(["dot"]);
    });

    it("write columns without an object per mark, polygons as rings", () => {
        const builder = createMarkBuffersBuilder();
        for (let i = 0; i < 200; i++) {
            builder.mark("a", i, i, i * 2, i).rect(i, 0, 1, i);
        }
        builder
            .mark("b", 0, 0, 0, 1)
            .polygon([
                Float64Array.of(0, 0, 4, 0, 4, 4),
                Float64Array.of(1, 1, 2, 1, 2, 2),
            ]);
        const buffers = builder.finish();
        expect(buffers.seriesIds).toEqual(["a", "b"]);
        const [rects, polygons] = buffers.runs;
        expect(rects?.length).toBe(200);
        expect(rects?.kind === "rect" && columnAt(rects.height, 150)).toBe(150);
        expect(
            polygons?.kind === "polygon" && Array.from(polygons.ringStart),
        ).toEqual([0, 3, 6]);
        expect(builder.finish().count).toBe(0);
    });

    it("map shapes through a transform: positions and layout lengths scale, pixel sizes stay", () => {
        const buffers = marksToBuffers(everyShapeMarks());
        const transform = affineTransform(2, 10, 2, -5);
        const shapes = buffers.runs.map((run) => shapeAt(run, 0, transform));
        expect(shapes[1]).toEqual({
            type: "rect",
            x: 410,
            y: 75,
            width: 120,
            height: 180,
        });
        expect(shapes[2]).toMatchObject({ cx: 610, cy: 395, r: 6 });
        expect(shapes[0]).toMatchObject({ innerRadius: 60, outerRadius: 160 });
        expect(shapes[4]).toMatchObject({ width: 3 });
        expect(shapes[5]).toMatchObject({ thickness: 40 });
        // a reversed axis keeps lengths positive
        const flipped = shapeAt(
            buffers.runs[1] as (typeof buffers.runs)[number],
            0,
            affineTransform(-1, 600, 1, 0),
        );
        expect(flipped).toEqual({
            type: "rect",
            x: 340,
            y: 40,
            width: 60,
            height: 90,
        });
    });

    it("read a mark in place through a cursor", () => {
        const buffers = marksToBuffers(everyShapeMarks());
        const cursor = createMarkCursor(buffers);
        const candle = buffers.runs[6];
        if (!candle) throw new Error();
        cursor.at(candle, 1);
        expect(cursor.index).toBe(7);
        expect(cursor.fields).toEqual({
            open: 1.5,
            high: 2.5,
            low: 0.4,
            close: 1,
        });
        expect(cursor.part).toBeUndefined();
        cursor.at(buffers.runs[2] as typeof candle, 0);
        expect(cursor.part).toBe("dot");
        expect(cursor.shape).toEqual({
            type: "circle",
            cx: 300,
            cy: 200,
            r: 6,
        });
    });
});
