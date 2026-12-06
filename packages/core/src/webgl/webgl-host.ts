// What the WebGL painter needs from the page, injected like the canvas painter's host: frames, the
// pixel ratio and the theme's changes, the computed style, plus the WebGL2 context itself, its
// loss and restoration, and a colour normalizer (a 1 × 1 2D context). By default all of it comes
// from the canvas' own window (`ownerDocument.defaultView`), never from globals (AGENTS.md rule 2);
// tests pass a fake one.
import { type CanvasHost, canvasHostOf } from "../canvas/canvas-host.ts";
import { parseCanvasColor, type Rgba } from "../canvas/raster-points.ts";

/** The canvas the WebGL painter draws on (an `HTMLCanvasElement`, or a stand-in in tests). */
export type WebglCanvas = Element & {
    width: number;
    height: number;
};

export interface WebglHost
    extends Omit<CanvasHost, "createCanvas" | "readStyle"> {
    readStyle: CanvasHost["readStyle"];
    /** the canvas' WebGL2 context (null where WebGL2 is missing) */
    context(canvas: WebglCanvas): WebGL2RenderingContext | null;
    /** calls back when the context is lost and when it is restored; returns the cleanup */
    observeContext(
        canvas: WebglCanvas,
        lost: () => void,
        restored: () => void,
    ): () => void;
    /** any CSS colour the page accepts, as RGBA (undefined: not a plain colour) */
    parseColor(value: string): Rgba | undefined;
}

/** The WebGL host of a canvas' window. */
export function webglHostOf(canvas: WebglCanvas): WebglHost {
    const page = canvasHostOf(canvas);
    let normalizer: CanvasRenderingContext2D | null | undefined;
    return {
        requestFrame: page.requestFrame,
        cancelFrame: page.cancelFrame,
        now: page.now,
        pixelRatio: page.pixelRatio,
        observePixelRatio: page.observePixelRatio,
        observeTheme: page.observeTheme,
        readStyle: page.readStyle,
        context: (target) =>
            (target as unknown as HTMLCanvasElement).getContext("webgl2", {
                antialias: true,
                // the marks painter fills a batch once per pixel, and polygons even-odd
                stencil: true,
                premultipliedAlpha: true,
                preserveDrawingBuffer: false,
            }),
        observeContext: (target, lost, restored) => {
            const onLost = (event: Event) => {
                // without it the context is never restored
                event.preventDefault();
                lost();
            };
            target.addEventListener("webglcontextlost", onLost);
            target.addEventListener("webglcontextrestored", restored);
            return () => {
                target.removeEventListener("webglcontextlost", onLost);
                target.removeEventListener("webglcontextrestored", restored);
            };
        },
        parseColor: (value) => {
            normalizer ??= canvas.ownerDocument
                .createElement("canvas")
                .getContext("2d");
            if (!normalizer) return undefined;
            normalizer.fillStyle = "#000";
            normalizer.fillStyle = value;
            return parseCanvasColor(normalizer.fillStyle);
        },
    };
}
