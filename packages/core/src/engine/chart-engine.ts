// The chart engine: one chart on screen. It measures the plot through an injected host, turns
// pointer gestures into commands (batched on the host's frames), and computes the view any
// renderer draws. It holds view state (size, hover, the gesture under way) and changes the model
// only by running commands. Gesture and host injection after Flow's and Calendar's engines
// (fragiola/flow and fragiola/calendar, packages/core/src/engine/), written fresh.

import type { CommandResult } from "../commands/command-types.ts";
import type { ChartData } from "../data/create-chart-data.ts";
import { dataExtentOf } from "../data/data-extent-of.ts";
import type { Direction } from "../geometry/inline-range.ts";
import type { ChartModel } from "../model/create-chart-model.ts";
import { type ChartHost, hostOf, type Size } from "./chart-host.ts";
import type {
    AxisView,
    ChartView,
    EngineChange,
    Hover,
    Insets,
    PlotRect,
    ViewStats,
} from "./engine-types.ts";
import { hoverAt } from "./hover-at.ts";
import { clearTouchAction, writeTouchAction } from "./structural-style.ts";
import { createViewComputer, type ViewLayout } from "./view.ts";

/** A wheel notch of 100 (pixels) zooms by e^(100 × this): about 16 %. */
const WHEEL_SPEED = 0.0015;
/** A wheel gesture ends after this long without a wheel event. */
const WHEEL_IDLE_MS = 150;
/** A press that moves less than this is a click. */
const CLICK_SLOP = 3;
const NO_INSETS: Insets = Object.freeze({
    top: 0,
    bottom: 0,
    start: 0,
    end: 0,
});

/** Every `engine.get` key and its value. */
export interface EngineGetMap {
    view: ChartView;
    hover: Hover | null;
    "plot-rect": PlotRect;
    "view-stats": ViewStats;
}

/** Every `engine.is` key. */
export type EngineIsKey = "hovering" | "panning" | "brushing" | "zooming";

/** Every `engine.run` action (screen actions: no dot) and its payload. */
export interface EngineActionMap {
    measure: Size;
    "hover-at": { readonly x: number; readonly y: number };
    "clear-hover": undefined;
}

/** What only an adapter calls. */
export interface EngineAdapter {
    /** wires the measured element: size observation, gestures, `touch-action`; returns the cleanup */
    attach(element: Element): () => void;
    /** the space around the plot and the page's direction */
    setLayout(layout: {
        readonly insets?: Insets;
        readonly direction?: Direction;
    }): void;
    /** stops listening to the model and the data, and drops every listener */
    destroy(): void;
}

export interface ChartEngine {
    run<A extends keyof EngineActionMap>(
        ...args: EngineActionMap[A] extends undefined
            ? [action: A, payload?: undefined]
            : [action: A, payload: EngineActionMap[A]]
    ): CommandResult<null>;
    get<K extends keyof EngineGetMap>(key: K): EngineGetMap[K];
    is(key: EngineIsKey): boolean;
    subscribe(listener: (change: EngineChange) => void): () => void;
    readonly adapter: EngineAdapter;
}

export interface ChartEngineOptions {
    readonly model: ChartModel;
    readonly data: ChartData;
    /** frames, timers, clock and size; default: the attached element's window */
    readonly host?: ChartHost;
    /** the axis wheel, drag and brush act on; default: the first x axis that is not a band */
    readonly zoomAxisId?: string;
}

interface Drag {
    readonly pointerId: number;
    readonly mode: "pan" | "brush";
    readonly startX: number;
    readonly startValue: number;
    readonly additive: boolean;
    /** the x the last pan step was computed from */
    lastX: number;
    x: number;
    moved: boolean;
}

/** Creates the engine of one chart. */
export function createChartEngine(options: ChartEngineOptions): ChartEngine {
    const { model, data } = options;
    let host = options.host;
    const listeners = new Set<(change: EngineChange) => void>();
    const extentOf = dataExtentOf(data);
    const viewComputer = createViewComputer(
        model,
        data,
        () => host?.now() ?? 0,
        (axisId, state) =>
            state.axes.find((axis) => axis.id === axisId)?.extent ??
            extentOf(axisId, state),
    );

    let layout: ViewLayout = {
        width: 0,
        height: 0,
        insets: NO_INSETS,
        direction: "ltr",
    };
    let hover: Hover | null = null;
    /** the pointer over the element, in its pixels (kept to recompute the hover after a change) */
    let pointer: { x: number; y: number } | null = null;
    let drag: Drag | null = null;
    const touches = new Map<number, { x: number; y: number }>();
    let pinchDistance = 0;
    let wheelDelta = 0;
    let wheelX = 0;
    let zooming = false;
    let wheelTimer: number | undefined;
    let frame: number | undefined;

    const emit = (change: EngineChange) => {
        for (const listener of [...listeners]) listener(change);
    };

    const view = () => viewComputer.compute(layout);

    const zoomAxis = (): AxisView | undefined => {
        const current = view();
        if (options.zoomAxisId) return current.axisBy[options.zoomAxisId];
        return current.axes.find(
            (axis) => axis.dimension === "x" && axis.scale.kind !== "band",
        );
    };

    const setHover = (next: Hover | null) => {
        const same =
            next === hover ||
            (next !== null &&
                hover !== null &&
                next.x === hover.x &&
                next.y === hover.y &&
                next.target?.seriesId === hover.target?.seriesId &&
                next.target?.index === hover.target?.index &&
                next.target?.px === hover.target?.px &&
                next.target?.py === hover.target?.py);
        if (same) return;
        hover = next;
        emit("hover");
    };

    const valueAt = (axis: AxisView, x: number) =>
        axis.scale.kind === "band" ? Number.NaN : axis.scale.invert(x);

    /** Applies the input gathered since the last frame. */
    const flush = () => {
        frame = undefined;
        const axis = zoomAxis();
        if (axis && wheelDelta !== 0) {
            model.run(
                "viewport.zoom",
                {
                    axisId: axis.axisId,
                    factor: Math.exp(wheelDelta * WHEEL_SPEED),
                    around: valueAt(axis, wheelX),
                },
                { transient: true },
            );
            wheelDelta = 0;
        }
        if (axis && drag?.moved) {
            const current = zoomAxis() ?? axis;
            if (drag.mode === "pan" && drag.x !== drag.lastX) {
                model.run(
                    "viewport.pan",
                    {
                        axisId: current.axisId,
                        by:
                            valueAt(current, drag.lastX) -
                            valueAt(current, drag.x),
                    },
                    { transient: true },
                );
                drag.lastX = drag.x;
            } else if (drag.mode === "brush") {
                model.run(
                    "brush.set",
                    {
                        axisId: current.axisId,
                        range: [drag.startValue, valueAt(current, drag.x)],
                    },
                    { transient: true },
                );
            }
        }
        if (pointer && !drag) {
            setHover(hoverAt(view(), data, pointer.x, pointer.y));
        }
    };

    const schedule = () => {
        if (frame === undefined && host) {
            frame = host.requestFrame(flush);
        }
    };

    const setGesture = (update: () => void) => {
        const before = `${drag?.moved ? drag.mode : ""}${zooming}`;
        update();
        if (`${drag?.moved ? drag.mode : ""}${zooming}` !== before)
            emit("gesture");
    };

    const endWheel = () => {
        wheelTimer = undefined;
        if (frame !== undefined) {
            host?.cancelFrame(frame);
            flush();
        }
        const axis = zoomAxis();
        if (axis) {
            // the gesture's one non-transient commit: the domain it ended on
            const domain = model.get("viewport")[axis.axisId];
            if (domain) {
                model.run("viewport.zoom", { axisId: axis.axisId, domain });
            } else {
                model.run("viewport.reset", { axisId: axis.axisId });
            }
        }
        setGesture(() => {
            zooming = false;
        });
    };

    // The model and the data are listened to only while someone listens to the engine or an
    // element is attached: an engine nobody uses holds no subscription (a React root mounted
    // twice by StrictMode, or dropped, leaks nothing).
    let users = 0;
    let stopSources: (() => void) | undefined;
    const onSourceChange = () => {
        emit("view");
        if (pointer) schedule();
    };
    /** bumped by `destroy`: releases handed out before it are spent */
    let epoch = 0;
    const retain = () => {
        const at = epoch;
        users += 1;
        if (users === 1) {
            const stopModel = model.subscribe(onSourceChange);
            const stopData = data.subscribe(onSourceChange);
            stopSources = () => {
                stopModel();
                stopData();
            };
        }
        let released = false;
        return () => {
            if (released || at !== epoch) return;
            released = true;
            users -= 1;
            if (users === 0) {
                stopSources?.();
                stopSources = undefined;
            }
        };
    };

    const local = (
        element: Element,
        event: { clientX: number; clientY: number },
    ) => {
        const rect = element.getBoundingClientRect();
        return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };

    const attach = (element: Element) => {
        host ??= hostOf(element);
        const activeHost = host;
        const release = retain();
        const stopObserving = activeHost.observeSize(element, (size) => {
            engine.run("measure", size);
        });
        writeTouchAction(element);

        const onWheel = (event: WheelEvent) => {
            event.preventDefault();
            const at = local(element, event);
            wheelX = at.x;
            wheelDelta +=
                event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
            setGesture(() => {
                zooming = true;
            });
            if (wheelTimer !== undefined) activeHost.clearTimer(wheelTimer);
            wheelTimer = activeHost.setTimer(endWheel, WHEEL_IDLE_MS);
            schedule();
        };
        const onPointerDown = (event: PointerEvent) => {
            const at = local(element, event);
            if (event.pointerType === "touch") {
                touches.set(event.pointerId, at);
                if (touches.size === 2) {
                    const [a, b] = [...touches.values()] as [
                        typeof at,
                        typeof at,
                    ];
                    pinchDistance = Math.hypot(a.x - b.x, a.y - b.y);
                    drag = null;
                    setGesture(() => {
                        zooming = true;
                    });
                    return;
                }
            }
            if (event.button !== 0 || drag) return;
            const axis = zoomAxis();
            (element as HTMLElement).setPointerCapture?.(event.pointerId);
            drag = {
                pointerId: event.pointerId,
                mode: event.shiftKey ? "brush" : "pan",
                startX: at.x,
                startValue: axis ? valueAt(axis, at.x) : Number.NaN,
                // a Shift press that does not move adds, as Ctrl and Cmd do
                additive: event.ctrlKey || event.metaKey || event.shiftKey,
                lastX: at.x,
                x: at.x,
                moved: false,
            };
        };
        const onPointerMove = (event: PointerEvent) => {
            const at = local(element, event);
            if (touches.has(event.pointerId)) {
                const before = touches.get(event.pointerId);
                touches.set(event.pointerId, at);
                if (touches.size === 2 && before) {
                    const [a, b] = [...touches.values()] as [
                        typeof at,
                        typeof at,
                    ];
                    const distance = Math.hypot(a.x - b.x, a.y - b.y);
                    if (pinchDistance > 0 && distance > 0) {
                        // a pinch: spreading the fingers zooms in (a negative wheel delta)
                        wheelDelta +=
                            Math.log(pinchDistance / distance) / WHEEL_SPEED;
                        wheelX = (a.x + b.x) / 2;
                        schedule();
                    }
                    pinchDistance = distance;
                    return;
                }
            }
            pointer = at;
            if (drag && drag.pointerId === event.pointerId) {
                drag.x = at.x;
                if (!drag.moved && Math.abs(at.x - drag.startX) > CLICK_SLOP) {
                    setGesture(() => {
                        (drag as Drag).moved = true;
                    });
                    setHover(null);
                }
            }
            schedule();
        };
        const onPointerUp = (event: PointerEvent) => {
            if (
                touches.delete(event.pointerId) &&
                touches.size === 1 &&
                zooming
            ) {
                pinchDistance = 0;
                endWheel();
                return;
            }
            const current = drag;
            if (!current || current.pointerId !== event.pointerId) return;
            (element as HTMLElement).releasePointerCapture?.(event.pointerId);
            if (frame !== undefined) {
                activeHost.cancelFrame(frame);
                frame = undefined;
            }
            const axis = zoomAxis();
            if (current.moved && axis) {
                // the gesture's one non-transient commit
                if (current.mode === "pan") {
                    model.run("viewport.pan", {
                        axisId: axis.axisId,
                        by:
                            valueAt(axis, current.lastX) -
                            valueAt(axis, current.x),
                    });
                } else {
                    model.run("brush.set", {
                        axisId: axis.axisId,
                        range: [current.startValue, valueAt(axis, current.x)],
                    });
                }
            } else if (!current.moved) {
                const target =
                    hoverAt(view(), data, current.x, local(element, event).y)
                        ?.target ?? null;
                if (target) {
                    const point = {
                        seriesId: target.seriesId,
                        index: target.index,
                    };
                    model.run(
                        current.additive ? "selection.add" : "selection.set",
                        {
                            points: [point],
                        },
                    );
                } else if (model.get("selection").length > 0) {
                    model.run("selection.clear", {});
                }
            }
            setGesture(() => {
                drag = null;
            });
            schedule();
        };
        const onPointerLeave = () => {
            pointer = null;
            if (!drag) setHover(null);
        };
        const onDoubleClick = () => {
            model.run("viewport.reset", {});
        };

        element.addEventListener("wheel", onWheel as EventListener, {
            passive: false,
        });
        element.addEventListener("pointerdown", onPointerDown as EventListener);
        element.addEventListener("pointermove", onPointerMove as EventListener);
        element.addEventListener("pointerup", onPointerUp as EventListener);
        element.addEventListener("pointercancel", onPointerUp as EventListener);
        element.addEventListener("pointerleave", onPointerLeave);
        element.addEventListener("dblclick", onDoubleClick);
        return () => {
            release();
            stopObserving();
            clearTouchAction(element);
            element.removeEventListener("wheel", onWheel as EventListener);
            element.removeEventListener(
                "pointerdown",
                onPointerDown as EventListener,
            );
            element.removeEventListener(
                "pointermove",
                onPointerMove as EventListener,
            );
            element.removeEventListener(
                "pointerup",
                onPointerUp as EventListener,
            );
            element.removeEventListener(
                "pointercancel",
                onPointerUp as EventListener,
            );
            element.removeEventListener("pointerleave", onPointerLeave);
            element.removeEventListener("dblclick", onDoubleClick);
            if (frame !== undefined) activeHost.cancelFrame(frame);
            if (wheelTimer !== undefined) activeHost.clearTimer(wheelTimer);
            frame = undefined;
            wheelTimer = undefined;
        };
    };

    const engine: ChartEngine = {
        run: ((action: string, payload?: unknown): CommandResult<null> => {
            switch (action) {
                case "measure": {
                    const size = payload as Size;
                    if (
                        size.width !== layout.width ||
                        size.height !== layout.height
                    ) {
                        layout = {
                            ...layout,
                            width: size.width,
                            height: size.height,
                        };
                        emit("view");
                    }
                    return { ok: true, value: null };
                }
                case "hover-at": {
                    const at = payload as { x: number; y: number };
                    pointer = at;
                    setHover(hoverAt(view(), data, at.x, at.y));
                    return { ok: true, value: null };
                }
                case "clear-hover":
                    pointer = null;
                    setHover(null);
                    return { ok: true, value: null };
                default:
                    return {
                        ok: false,
                        error: {
                            code: "unknown_command",
                            message: `No engine action "${action}"`,
                        },
                    };
            }
        }) as ChartEngine["run"],
        get: ((key: keyof EngineGetMap) => {
            switch (key) {
                case "view":
                    return view();
                case "hover":
                    return hover;
                case "plot-rect":
                    return view().plot;
                case "view-stats":
                    return viewComputer.stats();
                default:
                    return undefined;
            }
        }) as ChartEngine["get"],
        is: (key) => {
            switch (key) {
                case "hovering":
                    return hover !== null;
                case "panning":
                    return drag?.moved === true && drag.mode === "pan";
                case "brushing":
                    return drag?.moved === true && drag.mode === "brush";
                case "zooming":
                    return zooming;
                default:
                    return false;
            }
        },
        subscribe: (listener) => {
            const wrapped = (change: EngineChange) => listener(change);
            listeners.add(wrapped);
            const release = retain();
            return () => {
                listeners.delete(wrapped);
                release();
            };
        },
        adapter: {
            attach,
            setLayout: (next) => {
                const insets = next.insets ?? layout.insets;
                const direction = next.direction ?? layout.direction;
                const sameInsets =
                    insets === layout.insets ||
                    (insets.top === layout.insets.top &&
                        insets.bottom === layout.insets.bottom &&
                        insets.start === layout.insets.start &&
                        insets.end === layout.insets.end);
                if (sameInsets && direction === layout.direction) return;
                layout = {
                    ...layout,
                    insets: sameInsets ? layout.insets : insets,
                    direction,
                };
                emit("view");
            },
            destroy: () => {
                stopSources?.();
                stopSources = undefined;
                users = 0;
                epoch += 1;
                listeners.clear();
            },
        },
    };
    return engine;
}
