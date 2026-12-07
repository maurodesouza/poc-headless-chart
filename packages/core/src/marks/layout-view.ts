// A layout's view: its marks and guides, with the two questions the engine asks of them: which
// mark stands for a point (focus, announcements), and which mark is under a pixel (hover, click).
// Every layout's view is over mark buffers (`createBufferView`, Epic G and H): its marks are made
// as objects only on demand.
import type { PointRef } from "../model/chart-types.ts";
import type { Guide, LayoutFrame, Mark } from "./mark.ts";

/** What a layout hands the engine and its renderers. */
export interface LayoutView {
    /** the marks, in drawing order (the last is on top), made as objects when read */
    readonly marks: readonly Mark[];
    readonly guides: readonly Guide[];
    readonly frame: LayoutFrame;
    /** the mark of a point, if it is drawn */
    markOf(point: PointRef): Mark | undefined;
    /** the mark under a pixel (or within the slop of a thin one), the topmost first */
    hit(x: number, y: number): Mark | null;
}
