import { describe, expect, it } from "vitest";
import { actionFor, keymapFor } from "../../src/keyboard/keymap.ts";

describe("the keymap", () => {
    it("is data: every entry a key, an optional Shift and an action", () => {
        const keymap = keymapFor("ltr");
        expect(Object.isFrozen(keymap)).toBe(true);
        expect(keymap.map((entry) => entry.action)).toEqual(
            expect.arrayContaining([
                "next-point",
                "previous-point",
                "next-series",
                "previous-series",
                "first-point",
                "last-point",
                "page-forward",
                "page-back",
                "zoom-in",
                "zoom-out",
                "pan-forward",
                "pan-back",
                "select",
                "add-to-selection",
                "clear",
            ]),
        );
    });

    it("maps keys to actions, Shift included", () => {
        const keymap = keymapFor("ltr");
        expect(actionFor(keymap, "ArrowRight", false)).toBe("next-point");
        expect(actionFor(keymap, "ArrowRight", true)).toBe("pan-forward");
        expect(actionFor(keymap, "ArrowDown", true)).toBe("next-series");
        expect(actionFor(keymap, "+", true)).toBe("zoom-in");
        expect(actionFor(keymap, "=", false)).toBe("zoom-in");
        expect(actionFor(keymap, "Enter", true)).toBe("add-to-selection");
        expect(actionFor(keymap, " ", false)).toBe("select");
        expect(actionFor(keymap, "a", false)).toBeUndefined();
    });

    it("mirrors left and right in a right-to-left page", () => {
        const rtl = keymapFor("rtl");
        expect(actionFor(rtl, "ArrowLeft", false)).toBe("next-point");
        expect(actionFor(rtl, "ArrowRight", false)).toBe("previous-point");
        expect(actionFor(rtl, "ArrowLeft", true)).toBe("pan-forward");
        // the other keys do not change
        expect(actionFor(rtl, "Home", false)).toBe("first-point");
    });
});
