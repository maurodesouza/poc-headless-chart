import { describe, expect, it } from "vitest";
import {
    readChartTokens,
    TOKEN_NAMES,
} from "../../src/canvas/read-chart-tokens.ts";
import { fakeStyle } from "../fixtures/fake-canvas.ts";

describe("readChartTokens", () => {
    it("reads each series' tokens, falling back to the chart's, then to the defaults", () => {
        const tokens = readChartTokens(
            fakeStyle({
                color: "rgb(1, 2, 3)",
                "--chart-line-width": "2",
                "--chart-series-a-color": " #ff0000 ",
                "--chart-series-a-point-size": "4",
                "--chart-series-b-point-shape": "circle",
                "--chart-unselected-opacity": "0.3",
            }),
            ["a", "b"],
        );
        expect(tokens.series.a).toEqual({
            color: "#ff0000",
            lineWidth: 2,
            pointSize: 4,
            pointShape: "square",
            areaOpacity: 0.15,
        });
        expect(tokens.series.b).toEqual({
            color: "rgb(1, 2, 3)",
            lineWidth: 2,
            pointSize: 2,
            pointShape: "circle",
            areaOpacity: 0.15,
        });
        expect(tokens.unselectedOpacity).toBe(0.3);
        expect(Object.isFrozen(tokens.series)).toBe(true);
    });

    it("ignores values that are not numbers, and clamps the unselected opacity", () => {
        const tokens = readChartTokens(
            fakeStyle({
                "--chart-line-width": "thick",
                "--chart-unselected-opacity": "3",
            }),
            ["a"],
        );
        expect(tokens.series.a?.lineWidth).toBe(1);
        expect(tokens.series.a?.color).toBe("#000");
        expect(tokens.unselectedOpacity).toBe(1);
    });

    it("names a series' property after its id, with characters a name cannot hold as _", () => {
        expect(TOKEN_NAMES.series("walk-1", "color")).toBe(
            "--chart-series-walk-1-color",
        );
        expect(TOKEN_NAMES.series("a b.c", "color")).toBe(
            "--chart-series-a_b_c-color",
        );
    });
});
