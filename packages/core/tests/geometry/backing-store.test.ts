import { describe, expect, it } from "vitest";
import { backingStore } from "../../src/geometry/backing-store.ts";

describe("backingStore", () => {
    it("is the CSS size times the ratio, in whole device pixels", () => {
        expect(backingStore(400, 200, 2)).toEqual({
            width: 800,
            height: 400,
            scaleX: 2,
            scaleY: 2,
        });
    });

    it("corrects the scale for the rounding, so CSS pixels map exactly onto the store", () => {
        const store = backingStore(100.5, 50.25, 1.5);
        expect(store.width).toBe(151);
        expect(store.height).toBe(75);
        expect(store.scaleX * 100.5).toBeCloseTo(151, 10);
        expect(store.scaleY * 50.25).toBeCloseTo(75, 10);
    });

    it("keeps an empty size empty and a bad ratio at 1", () => {
        expect(backingStore(0, 0, 2)).toEqual({
            width: 0,
            height: 0,
            scaleX: 2,
            scaleY: 2,
        });
        expect(backingStore(10, 10, 0).width).toBe(10);
    });
});
