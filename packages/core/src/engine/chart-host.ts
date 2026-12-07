// What the engine needs from the page, injected: frames, timers, a clock and size observation.
// By default it comes from the plot element's own window (`ownerDocument.defaultView`), never
// from globals, so the engine runs in an iframe or a popout, and tests pass a fake one.

export interface Size {
    readonly width: number;
    readonly height: number;
}

/** What an idle callback may spend: the time left before the browser needs the thread. */
export interface IdleBudget {
    timeRemaining(): number;
}

export interface ChartHost {
    requestFrame(callback: (time: number) => void): number;
    cancelFrame(id: number): void;
    setTimer(callback: () => void, ms: number): number;
    clearTimer(id: number): void;
    now(): number;
    /**
     * Calls back when the page is idle (after its frames), for work no frame waits for: the hit
     * test's indexes, the density pyramid (Epic E). Optional: without it the engine waits a frame,
     * then a timer, and gives itself a few milliseconds.
     */
    requestIdle?(callback: (budget: IdleBudget) => void): number;
    cancelIdle?(id: number): void;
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
        ...(typeof view.requestIdleCallback === "function"
            ? {
                  requestIdle: (callback: (budget: IdleBudget) => void) =>
                      view.requestIdleCallback(callback, { timeout: 500 }),
                  cancelIdle: (id: number) => view.cancelIdleCallback(id),
              }
            : {}),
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
            // its first observation comes after the frame's layout and before its paint: no
            // layout forced in the middle of the page's own work (Epic H)
            observer.observe(target);
            return () => observer.disconnect();
        },
    };
}
