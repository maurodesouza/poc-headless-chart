// What the canvas painter needs from the page, injected like the engine's host
// (`engine/chart-host.ts`): frames, the device pixel ratio and its changes, the theme's changes and
// the computed style tokens are read from. By default all of it comes from the canvas' own window
// (`ownerDocument.defaultView`), never from globals (AGENTS.md rule 2); tests pass a fake one.
import { hostOf, type IdleBudget } from "../engine/chart-host.ts";

/** The part of a computed style the painter reads: custom properties. */
export interface TokenSource {
    getPropertyValue(name: string): string;
}

export interface CanvasHost {
    requestFrame(callback: (time: number) => void): number;
    cancelFrame(id: number): void;
    now(): number;
    /** the page's idle time, for the density pyramid (optional: frames stand in for it) */
    requestIdle?(callback: (budget: IdleBudget) => void): number;
    cancelIdle?(id: number): void;
    /** the device pixels per CSS pixel now */
    pixelRatio(): number;
    /** calls back when the device pixel ratio changes (a zoom, a move to another screen) */
    observePixelRatio(callback: () => void): () => void;
    /**
     * Calls back when the theme may have changed: an attribute of the root element (`data-theme`,
     * `class`, `style`) or `prefers-color-scheme`.
     */
    observeTheme(callback: () => void): () => void;
    /**
     * whether the page asks for reduced motion (`prefers-reduced-motion: reduce`): the exact frame
     * then replaces a gesture's sampled step at once instead of blending in (optional: blends)
     */
    reducedMotion?(): boolean;
    /** the element's computed style (read on a theme change only, never per frame) */
    readStyle(element: Element): TokenSource;
    /**
     * A canvas off the page, for the painter's copy of its last exact frame (the zoom preview).
     * Without it the painter never previews.
     */
    createCanvas?(width: number, height: number): OffPageCanvas;
}

/** A canvas the painter draws into off the page (an `HTMLCanvasElement` or an `OffscreenCanvas`). */
export interface OffPageCanvas {
    width: number;
    height: number;
    getContext(type: "2d"): CanvasDrawingContext | null;
}

/** The part of a 2D context the painter uses (an `HTMLCanvasElement`'s or an `OffscreenCanvas`'). */
export type CanvasDrawingContext =
    | CanvasRenderingContext2D
    | OffscreenCanvasRenderingContext2D;

/** The canvas host of an element's window. */
export function canvasHostOf(element: Element): CanvasHost {
    const view = element.ownerDocument.defaultView;
    if (!view) {
        throw new Error("The chart's canvas is not in a window");
    }
    const frames = hostOf(element);
    return {
        requestFrame: frames.requestFrame,
        cancelFrame: frames.cancelFrame,
        now: frames.now,
        ...(frames.requestIdle && frames.cancelIdle
            ? { requestIdle: frames.requestIdle, cancelIdle: frames.cancelIdle }
            : {}),
        pixelRatio: () => view.devicePixelRatio || 1,
        observePixelRatio: (callback) => {
            // a media query on the current ratio fires once when it stops matching: re-armed on
            // every change
            let query: MediaQueryList | undefined;
            const arm = () => {
                query?.removeEventListener("change", onChange);
                query = view.matchMedia?.(
                    `(resolution: ${view.devicePixelRatio || 1}dppx)`,
                );
                query?.addEventListener("change", onChange);
            };
            const onChange = () => {
                arm();
                callback();
            };
            arm();
            return () => query?.removeEventListener("change", onChange);
        },
        observeTheme: (callback) => {
            const root = element.ownerDocument.documentElement;
            const observer = view.MutationObserver
                ? new view.MutationObserver(() => callback())
                : undefined;
            observer?.observe(root, {
                attributes: true,
                attributeFilter: ["data-theme", "class", "style"],
            });
            const scheme = view.matchMedia?.("(prefers-color-scheme: dark)");
            scheme?.addEventListener("change", callback);
            return () => {
                observer?.disconnect();
                scheme?.removeEventListener("change", callback);
            };
        },
        reducedMotion: () =>
            view.matchMedia?.("(prefers-reduced-motion: reduce)").matches ??
            false,
        readStyle: (target) => view.getComputedStyle(target),
        createCanvas: (width, height) => {
            const surface = element.ownerDocument.createElement("canvas");
            surface.width = width;
            surface.height = height;
            return surface;
        },
    };
}
