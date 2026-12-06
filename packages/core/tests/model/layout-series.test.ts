// A layout's series names no axes (decision 41); the families' state fields load, read and save.
import { describe, expect, it } from "vitest";
import { createChartModel } from "../../src/model/create-chart-model.ts";
import { validateChart } from "../../src/model/validate-chart.ts";

describe("series a layout places", () => {
    it("need no axes, while a cartesian kind still requires both", () => {
        expect(
            validateChart({
                version: 1,
                axes: [],
                series: [{ id: "p", kind: "pie" }],
            }),
        ).toEqual([]);
        expect(
            validateChart({
                version: 1,
                axes: [],
                series: [{ id: "l", kind: "candlestick" }],
            }).map((issue) => [issue.path, issue.message]),
        ).toEqual([
            ["/series/0/xAxisId", "is required for a candlestick series"],
            ["/series/0/yAxisId", "is required for a candlestick series"],
        ]);
    });

    it("are stored with empty axis ids and saved without them", () => {
        const model = createChartModel({
            version: 1,
            axes: [],
            series: [{ id: "p", kind: "pie" }],
            exploded: [{ seriesId: "p", index: 1 }],
        });
        expect(model.get("series-by", { id: "p" })).toMatchObject({
            xAxisId: "",
            yAxisId: "",
        });
        const saved = model.get("chart-json");
        expect(saved.series[0]).toEqual({
            id: "p",
            kind: "pie",
            hidden: false,
        });
        expect(saved.exploded).toEqual([{ seriesId: "p", index: 1 }]);
        expect(() => createChartModel(saved)).not.toThrow();
    });

    it("load the families' fields only when present, and validate them", () => {
        const plain = createChartModel({ version: 1, axes: [], series: [] });
        expect("camera" in plain.get("chart-state")).toBe(false);
        expect(plain.get("camera")).toBeNull();
        expect(plain.get("drill")).toBeNull();
        expect(plain.get("pinned")).toEqual([]);
        expect(
            validateChart({
                version: 1,
                axes: [],
                series: [],
                camera: { yaw: 0, pitch: 2, distance: 0, target: [0, 0] },
            }).map((issue) => issue.path),
        ).toEqual(["/camera/pitch", "/camera/distance", "/camera/target"]);
    });
});
