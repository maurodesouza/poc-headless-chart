import { describe, expect, it } from "vitest";
import { createChartData } from "../../src/data/create-chart-data.ts";

describe("a series' named fields", () => {
    it("are stored beside x and y", () => {
        const data = createChartData();
        const open = Float64Array.of(1, 2);
        expect(
            data.set("c", {
                x: Float64Array.of(0, 1),
                y: Float64Array.of(3, 4),
                fields: { open },
            }).ok,
        ).toBe(true);
        expect(data.get("c")?.fields?.open).toBe(open);
    });

    it("must be Float64Arrays of x's length", () => {
        const data = createChartData();
        const x = Float64Array.of(0, 1);
        expect(
            data.set("c", { x, y: x, fields: { open: Float64Array.of(1) } }),
        ).toMatchObject({ ok: false, error: { path: "/fields/open" } });
        expect(
            data.set("c", {
                x,
                y: x,
                fields: { open: [1, 2] as unknown as Float64Array },
            }),
        ).toMatchObject({ ok: false, error: { path: "/fields/open" } });
    });
});
