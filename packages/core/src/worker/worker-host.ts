// What the worker painter needs from the page: the canvas host's frames, pixel ratio, theme and
// computed style, plus a colour normalizer (the worker gets plain RGBA, not CSS colours). By
// default all of it comes from the canvas' own window, never from globals (AGENTS.md rule 2).
import { type CanvasHost, canvasHostOf } from "../canvas/canvas-host.ts";
import { parseCanvasColor, type Rgba } from "../canvas/raster-points.ts";

export interface WorkerPainterHost extends CanvasHost {
    /** any CSS colour the page accepts, as RGBA (undefined: not a plain colour) */
    parseColor(value: string): Rgba | undefined;
}

/** The worker painter's host of an element's window. */
export function workerHostOf(element: Element): WorkerPainterHost {
    const page = canvasHostOf(element);
    let normalizer: CanvasRenderingContext2D | null | undefined;
    return {
        ...page,
        parseColor: (value) => {
            normalizer ??= element.ownerDocument
                .createElement("canvas")
                .getContext("2d");
            if (!normalizer) return undefined;
            normalizer.fillStyle = "#000";
            normalizer.fillStyle = value;
            return parseCanvasColor(normalizer.fillStyle);
        },
    };
}
