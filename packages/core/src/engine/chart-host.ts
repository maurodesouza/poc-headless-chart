// What the engine needs from the page, injected: frames, timers, a clock and size observation.
// By default it comes from the plot element's own window (`ownerDocument.defaultView`), never
// from globals, so the engine runs in an iframe or a popout, and tests pass a fake one.

export interface Size {
    readonly width: number;
    readonly height: number;
}

export interface ChartHost {
    requestFrame(callback: (time: number) => void): number;
    cancelFrame(id: number): void;
    setTimer(callback: () => void, ms: number): number;
    clearTimer(id: number): void;
    now(): number;
    /** calls back with the element's content size now and on every change; returns the cleanup */
    observeSize(element: Element, callback: (size: Size) => void): () => void;
}

/** The host of an element's window. */
export function hostOf(element: Element): ChartHost {
    const view = element.ownerDocument.defaultView;
    if (!view) {
        throw new Error("The chart's element is not in a window");
    }
    return {
        requestFrame: (callback) => view.requestAnimationFrame(callback),
        cancelFrame: (id) => view.cancelAnimationFrame(id),
        setTimer: (callback, ms) => view.setTimeout(callback, ms),
        clearTimer: (id) => view.clearTimeout(id),
        now: () => view.performance.now(),
        observeSize: (target, callback) => {
            const measure = () => {
                const rect = target.getBoundingClientRect();
                callback({ width: rect.width, height: rect.height });
            };
            if (!view.ResizeObserver) {
                measure();
                return () => {};
            }
            const observer = new view.ResizeObserver((entries) => {
                const box = entries[0]?.contentRect;
                if (box) callback({ width: box.width, height: box.height });
            });
            observer.observe(target);
            measure();
            return () => observer.disconnect();
        },
    };
}
