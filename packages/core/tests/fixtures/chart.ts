import { createChartData } from "../../src/data/create-chart-data.ts";
import { dataExtentOf } from "../../src/data/data-extent-of.ts";
import type { ChartDocument } from "../../src/model/chart-types.ts";
import { createChartModel } from "../../src/model/create-chart-model.ts";

/** A time axis `x`, two value axes `y` and `y2`, three line series (b on y2). */
export const DOCUMENT: ChartDocument = {
    version: 1,
    axes: [
        { id: "x", dimension: "x", scale: "time" },
        { id: "y", dimension: "y", scale: "linear" },
        { id: "y2", dimension: "y", scale: "linear" },
    ],
    series: [
        { id: "a", kind: "line", xAxisId: "x", yAxisId: "y" },
        { id: "b", kind: "line", xAxisId: "x", yAxisId: "y2" },
        { id: "c", kind: "area", xAxisId: "x", yAxisId: "y" },
    ],
};

/** A model and data store over DOCUMENT, with 1 000 points per series (x = 0..999 000 ms). */
export function createFixture(points = 1000) {
    const data = createChartData();
    const model = createChartModel(DOCUMENT, { extentOf: dataExtentOf(data) });
    const x = new Float64Array(points).map((_, i) => i * 1000);
    data.set("a", {
        x,
        y: new Float64Array(points).map((_, i) => Math.sin(i / 20) * 10),
    });
    data.set("b", { x, y: new Float64Array(points).map((_, i) => i) });
    data.set("c", {
        x,
        y: new Float64Array(points).map((_, i) => 5 + Math.cos(i / 30)),
    });
    return { model, data };
}
