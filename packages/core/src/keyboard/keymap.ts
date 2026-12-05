// The chart's keymap as data (`engine.get("keymap")`): an app documents it from the same entries
// the engine follows, with its own text. Keys are logical: in a right-to-left page the x axis is
// mirrored, so ArrowLeft moves to the next point (towards larger x) and ArrowRight to the
// previous one.
import type { Direction } from "../geometry/inline-range.ts";

/** What a key does. */
export type KeyAction =
    | "next-point"
    | "previous-point"
    | "next-series"
    | "previous-series"
    | "first-point"
    | "last-point"
    | "page-forward"
    | "page-back"
    | "zoom-in"
    | "zoom-out"
    | "pan-forward"
    | "pan-back"
    | "select"
    | "add-to-selection"
    | "clear";

/** One key of the keymap: `KeyboardEvent.key`, with or without Shift (absent: either). */
export interface KeymapEntry {
    readonly key: string;
    readonly shift?: boolean;
    readonly action: KeyAction;
}

function entries(forward: string, back: string): readonly KeymapEntry[] {
    return Object.freeze(
        [
            { key: forward, shift: false, action: "next-point" },
            { key: back, shift: false, action: "previous-point" },
            { key: forward, shift: true, action: "pan-forward" },
            { key: back, shift: true, action: "pan-back" },
            { key: "ArrowDown", action: "next-series" },
            { key: "ArrowUp", action: "previous-series" },
            { key: "Home", action: "first-point" },
            { key: "End", action: "last-point" },
            { key: "PageDown", action: "page-forward" },
            { key: "PageUp", action: "page-back" },
            { key: "+", action: "zoom-in" },
            { key: "=", action: "zoom-in" },
            { key: "-", action: "zoom-out" },
            { key: "_", action: "zoom-out" },
            { key: "Enter", shift: false, action: "select" },
            { key: " ", shift: false, action: "select" },
            { key: "Enter", shift: true, action: "add-to-selection" },
            { key: " ", shift: true, action: "add-to-selection" },
            { key: "Escape", action: "clear" },
        ].map((entry) => Object.freeze(entry as KeymapEntry)),
    );
}

const LTR = entries("ArrowRight", "ArrowLeft");
const RTL = entries("ArrowLeft", "ArrowRight");

/** The keymap of a page direction. */
export function keymapFor(direction: Direction): readonly KeymapEntry[] {
    return direction === "rtl" ? RTL : LTR;
}

/** The action of a key press in a keymap, or undefined. */
export function actionFor(
    keymap: readonly KeymapEntry[],
    key: string,
    shift: boolean,
): KeyAction | undefined {
    return keymap.find(
        (entry) =>
            entry.key === key &&
            (entry.shift === undefined || entry.shift === shift),
    )?.action;
}
