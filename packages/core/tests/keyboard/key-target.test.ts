import { describe, expect, it } from "vitest";
import { createChartData } from "../../src/data/create-chart-data.ts";
import {
    type KeyTargetContext,
    keyTarget,
} from "../../src/keyboard/key-target.ts";
import { seriesOrder } from "../../src/keyboard/series-order.ts";
import type { SeriesDescriptor } from "../../src/model/chart-types.ts";
import type { Range } from "../../src/scale/range.ts";

const series = (id: string): SeriesDescriptor => ({
    id,
    kind: "line",
    xAxisId: "x",
    yAxisId: "y",
    hidden: false,
});

/** a: x 0..99, b: x 0.5, 2.5, ... (every other half), c: a scatter in random x order */
function setup(domain?: Range) {
    const data = createChartData();
    data.set("a", {
        x: new Float64Array(100).map((_, i) => i),
        y: new Float64Array(100).map((_, i) => (i === 5 ? Number.NaN : i)),
    });
    data.set("b", {
        x: new Float64Array(50).map((_, i) => i * 2 + 0.5),
        y: new Float64Array(50).fill(1),
    });
    data.set(
        "c",
        { x: new Float64Array([30, 10, 20]), y: new Float64Array([1, 2, 3]) },
        { sorted: false },
    );
    const context = (
        focused: KeyTargetContext["focused"],
        visible = [series("a"), series("b"), series("c")],
    ): KeyTargetContext => ({
        data,
        series: visible,
        domainOf: () => domain,
        focused,
    });
    return { data, context };
}

describe("keyTarget", () => {
    it("starts on the first point in view of the first series", () => {
        const { context } = setup([10.5, 40]);
        expect(keyTarget("next-point", context(null))).toEqual({
            seriesId: "a",
            index: 11,
        });
    });

    it("starts on the last point in view with End", () => {
        const { context } = setup([10.5, 40]);
        expect(keyTarget("last-point", context(null))?.index).toBe(40);
    });

    it("steps to the next and previous point, skipping gaps, and stays at the ends", () => {
        const { context } = setup();
        expect(
            keyTarget("next-point", context({ seriesId: "a", index: 4 })),
        ).toEqual({ seriesId: "a", index: 6 });
        expect(
            keyTarget("previous-point", context({ seriesId: "a", index: 6 })),
        ).toEqual({ seriesId: "a", index: 4 });
        expect(
            keyTarget("next-point", context({ seriesId: "a", index: 99 })),
        ).toBeNull();
        expect(
            keyTarget("previous-point", context({ seriesId: "a", index: 0 })),
        ).toBeNull();
    });

    it("goes to the first and last point in view, and jumps by a tenth of the view", () => {
        const { context } = setup([20, 59]);
        const at = { seriesId: "a", index: 30 };
        expect(keyTarget("first-point", context(at))?.index).toBe(20);
        expect(keyTarget("last-point", context(at))?.index).toBe(59);
        expect(keyTarget("page-forward", context(at))?.index).toBe(34);
        expect(keyTarget("page-back", context(at))?.index).toBe(26);
    });

    it("switches series at the nearest point by x, skipping series not listed (hidden)", () => {
        const { context } = setup();
        expect(
            keyTarget("next-series", context({ seriesId: "a", index: 41 })),
        ).toEqual({ seriesId: "b", index: 20 });
        expect(
            keyTarget("previous-series", context({ seriesId: "b", index: 20 })),
        ).toEqual({ seriesId: "a", index: 40 });
        expect(
            keyTarget(
                "next-series",
                context({ seriesId: "a", index: 41 }, [
                    series("a"),
                    series("c"),
                ]),
            ),
        ).toEqual({ seriesId: "c", index: 0 });
        expect(
            keyTarget("previous-series", context({ seriesId: "a", index: 1 })),
        ).toBeNull();
    });

    it("walks an unsorted series in x order", () => {
        const { context, data } = setup();
        const stored = data.get("c");
        if (!stored) throw new Error();
        const order = seriesOrder(stored);
        expect([0, 1, 2].map((rank) => order.indexAt(rank))).toEqual([1, 2, 0]);
        expect(order.rankOf(0)).toBe(2);
        expect(
            keyTarget("next-point", context({ seriesId: "c", index: 1 })),
        ).toEqual({ seriesId: "c", index: 2 });
        expect(
            keyTarget("first-point", context({ seriesId: "c", index: 0 })),
        ).toEqual({ seriesId: "c", index: 1 });
    });

    it("restarts from the first series when the focused point is gone", () => {
        const { context } = setup();
        expect(
            keyTarget("next-point", context({ seriesId: "a", index: 500 })),
        ).toEqual({ seriesId: "a", index: 0 });
        expect(
            keyTarget("next-point", context({ seriesId: "zzz", index: 0 })),
        ).toEqual({ seriesId: "a", index: 0 });
        expect(keyTarget("next-point", context(null, []))).toBeNull();
    });
});
