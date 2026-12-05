import { describe, expect, it } from "vitest";
import { createChartData } from "../../src/data/create-chart-data.ts";
import { dataExtentOf } from "../../src/data/data-extent-of.ts";
import { createChartModel } from "../../src/model/create-chart-model.ts";
import { DOCUMENT } from "../fixtures/chart.ts";

describe("createChartData", () => {
    it("stores typed arrays by series id, with a revision each and an extent", () => {
        const data = createChartData();
        const x = new Float64Array([1, 2, 3]);
        const y = new Float64Array([5, Number.NaN, -2]);
        const result = data.set("a", { x, y });
        expect(result).toEqual({
            ok: true,
            value: { seriesId: "a", revision: 1 },
        });
        const stored = data.get("a");
        expect(stored?.x).toBe(x);
        expect(stored?.y).toBe(y);
        expect(stored?.extent).toEqual({ x: [1, 3], y: [-2, 5] });
        data.set("b", { x, y });
        expect(data.revision("a")).toBe(1);
        expect(data.revision("b")).toBe(2);
        data.set("a", { x, y });
        expect(data.revision("a")).toBe(3);
        expect(data.revision()).toBe(3);
        expect(data.revision("none")).toBe(0);
    });

    it("refuses an unsorted x for a line, with the index, and accepts it for a scatter", () => {
        const data = createChartData();
        const values = {
            x: new Float64Array([0, 2, 1]),
            y: new Float64Array(3),
        };
        const refused = data.set("a", values);
        expect(refused.ok).toBe(false);
        expect(!refused.ok && refused.error).toMatchObject({
            code: "invalid_payload",
            path: "/x/2",
        });
        expect(data.get("a")).toBeUndefined();
        expect(data.set("a", values, { sorted: false }).ok).toBe(true);
    });

    it("refuses arrays of different lengths or of the wrong type, never throws", () => {
        const data = createChartData();
        expect(
            data.set("a", { x: new Float64Array(2), y: new Float64Array(3) })
                .ok,
        ).toBe(false);
        expect(
            data.set("a", {
                x: [1, 2] as unknown as Float64Array,
                y: new Float64Array(2),
            }).ok,
        ).toBe(false);
    });

    it("notifies on set and delete", () => {
        const data = createChartData();
        const seen: string[] = [];
        data.subscribe((id) => seen.push(id));
        data.set("a", { x: new Float64Array(1), y: new Float64Array(1) });
        expect(data.delete("a")).toBe(true);
        expect(data.delete("a")).toBe(false);
        expect(seen).toEqual(["a", "a"]);
    });
});

describe("dataExtentOf", () => {
    it("unites the extents of the series on an axis, hidden ones included", () => {
        const data = createChartData();
        const model = createChartModel(DOCUMENT);
        data.set("a", {
            x: new Float64Array([0, 10]),
            y: new Float64Array([1, 2]),
        });
        data.set("c", {
            x: new Float64Array([5, 20]),
            y: new Float64Array([-4, 0]),
        });
        data.set("b", {
            x: new Float64Array([0, 1]),
            y: new Float64Array([100, 200]),
        });
        model.run("series.hide", { seriesId: "c" });
        const extentOf = dataExtentOf(data);
        const state = model.get("chart-state");
        expect(extentOf("x", state)).toEqual([0, 20]);
        expect(extentOf("y", state)).toEqual([-4, 2]);
        expect(extentOf("y2", state)).toEqual([100, 200]);
        expect(extentOf("none", state)).toBeUndefined();
    });
});
