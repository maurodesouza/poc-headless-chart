// The chart engine: one chart on screen. It measures the plot through an injected host, turns
// pointer gestures into commands (batched on the host's frames), and computes the view any
// renderer draws. It holds view state (size, hover, the gesture under way) and changes the model
// only by running commands. Gesture and host injection after Flow's and Calendar's engines
// (fragiola/flow and fragiola/calendar, packages/core/src/engine/), written fresh.

import type { CommandResult } from "../commands/command-types.ts";
import type { ChartData } from "../data/create-chart-data.ts";
import { dataExtentOf } from "../data/data-extent-of.ts";
import type { Direction } from "../geometry/inline-range.ts";
import {
    announcementOf,
    type ChartAnnouncement,
    KEYBOARD_META,
} from "../keyboard/announcement.ts";
import {
    type KeyTargetContext,
    keyTarget,
    type NavigationAction,
} from "../keyboard/key-target.ts";
import {
    actionFor,
    type KeyAction,
    type KeymapEntry,
    keymapFor,
} from "../keyboard/keymap.ts";
import type {
    ChartLayout,
    LayoutGestureContext,
    LayoutInput,
    LayoutPress,
} from "../marks/chart-layout.ts";
import { isBufferView } from "../marks/create-buffer-view.ts";
import type { Mark } from "../marks/mark.ts";
import type { PointRef } from "../model/chart-types.ts";
import type { ChartModel } from "../model/create-chart-model.ts";
import { type ChartHost, hostOf, type Size } from "./chart-host.ts";
import type {
    AxisView,
    ChartView,
    EngineChange,
    FocusTarget,
    Hover,
    HoverTarget,
    Insets,
    PlotRect,
    ViewStats,
} from "./engine-types.ts";
import { hoverAt, pendingIndexes } from "./hover-at.ts";
import { runWhenIdle } from "./run-when-idle.ts";
import { clearTouchAction, writeTouchAction } from "./structural-style.ts";
import { createViewComputer, type ViewLayout } from "./view.ts";

/** A wheel notch of 100 (pixels) zooms by e^(100 × this): about 16 %. */
const WHEEL_SPEED = 0.0015;
/** A wheel gesture ends after this long without a wheel event. */
const WHEEL_IDLE_MS = 150;
/** A press that moves less than this is a click. */
const CLICK_SLOP = 3;
/** `+` zooms in to this share of the span around the focused point; `-` by its inverse. */
const KEY_ZOOM = 0.8;
/** Shift with an arrow pans by this share of the span. */
const KEY_PAN = 0.1;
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
    /** the keys the plot answers, for the page's direction (the app documents them) */
    keymap: readonly KeymapEntry[];
    /** the point with the keyboard focus, on a visible series, with its pixels */
    "focused-point": FocusTarget | null;
    /** the last announcement (a record: the app's formatter turns it into text) */
    announcement: ChartAnnouncement | null;
}

/**
 * Every `engine.is` key: `focused` is the plot having the DOM focus, `focus-visible` the same
 * from the keyboard (the browser's `:focus-visible`); `hit-ready` is the hit test able to answer
 * (a big scatter series' index is built after the first frame; until then hover, click and the
 * crosshair have no target, and the engine emits `hover` when it becomes ready). `pressing` is a
 * layout's own drag under way (a map's pan, a globe's turn, a node's drag: `ChartLayout.press`),
 * which the painters step as they step a pan.
 */
export type EngineIsKey =
    | "hovering"
    | "panning"
    | "brushing"
    | "zooming"
    | "pressing"
    | "focused"
    | "focus-visible"
    | "hit-ready";

/** Every `engine.run` action (screen actions: no dot) and its payload. */
export interface EngineActionMap {
    measure: Size;
    "hover-at": { readonly x: number; readonly y: number };
    "clear-hover": undefined;
    /** a key press on the plot, as the keyboard would send it (`KeyboardEvent.key`) */
    key: { readonly key: string; readonly shift?: boolean };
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
    /**
     * The family's layout (polar, hierarchy, ...): it places the marks and answers hover, keys
     * and gestures for them. Without one, the chart is cartesian.
     */
    readonly layout?: ChartLayout;
}

interface Drag {
    readonly pointerId: number;
    readonly mode: "pan" | "brush" | "layout";
    readonly startX: number;
    readonly startY: number;
    readonly startValue: number;
    readonly additive: boolean;
    /** a press the layout took */
    readonly press?: LayoutPress;
    y: number;
    /** the x the last pan step was computed from */
    lastX: number;
    x: number;
    moved: boolean;
}

/** Creates the engine of one chart. */
export function createChartEngine(options: ChartEngineOptions): ChartEngine {
    const { model, data } = options;
    const chartLayout = options.layout;
    let host = options.host;
    const listeners = new Set<(change: EngineChange) => void>();
    const extentOf = dataExtentOf(data);
    const viewComputer = createViewComputer(
        model,
        data,
        () => host?.now() ?? 0,
        (axisId, state) =>
            state.axes.find((axis) => axis.id === axisId)?.extent ??
            chartLayout?.extent?.(axisId, state, data) ??
            extentOf(axisId, state),
        chartLayout,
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
    let wheelY = 0;
    let zooming = false;
    let wheelTimer: number | undefined;
    /** the layout took this wheel gesture: its `wheelEnd` commits it, not the cartesian zoom */
    let layoutWheeled = false;
    let frame: number | undefined;
    let focused = false;
    let focusVisible = false;
    let announcement: ChartAnnouncement | null = null;
    let focusCache:
        | {
              point: PointRef | null;
              view: ChartView;
              target: FocusTarget | null;
          }
        | undefined;

    const emit = (change: EngineChange) => {
        for (const listener of [...listeners]) listener(change);
    };

    const view = () => viewComputer.compute(layout);

    // ---- the layout's side: hits, focus and gestures through its marks ----
    const layoutInput = (current: ChartView): LayoutInput => ({
        state: model.get("chart-state"),
        data,
        plot: current.plot,
        direction: layout.direction,
        axisBy: current.axisBy,
    });
    const gestureContext = (): LayoutGestureContext | undefined => {
        const current = view();
        if (!current.layout) return undefined;
        return {
            view: current.layout,
            input: layoutInput(current),
            run: (command, payload, runOptions) =>
                model.run(command as never, payload as never, runOptions),
        };
    };
    const targetOf = (mark: Mark): HoverTarget => ({
        seriesId: mark.seriesId,
        index: mark.index,
        x: data.get(mark.seriesId)?.x[mark.index] ?? mark.index,
        y: mark.value,
        px: mark.x,
        py: mark.y,
    });
    // ---- the hit test's deferred indexes (Epic E): built in idle time after the first frame ----
    let stopWarming: (() => void) | undefined;
    /** a layout on the render pipeline: its one index over the buffers (Epic G) */
    const bufferIndexOf = () => {
        const layout = view().layout;
        return layout && isBufferView(layout) ? layout.index : undefined;
    };
    const hitReady = (): boolean =>
        chartLayout !== undefined
            ? (bufferIndexOf()?.built ?? true)
            : pendingIndexes(view(), data).length === 0;
    /** Builds the visible series' deferred indexes in the page's idle time, then says so. */
    const warmIndexes = () => {
        if (stopWarming || !host || users === 0 || hitReady()) return;
        stopWarming = runWhenIdle(host, (stop) => {
            // not during a gesture: a buffer layout's steps may make new buffers (a 3D camera's),
            // and their index is wanted at rest (Epic H)
            if (chartLayout && (drag || zooming)) return false;
            // a buffer layout's index is built in one go (a query builds it too, when asked first)
            bufferIndexOf()?.build();
            for (const index of chartLayout
                ? []
                : pendingIndexes(view(), data)) {
                if (!index.prepare(stop)) return false;
            }
            stopWarming = undefined;
            // the pointer may be resting on the plot: it gets its target now
            if (pointer && !drag && !zooming) {
                hover = hoverOf(pointer.x, pointer.y);
            }
            emit("hover");
            return true;
        });
    };

    /** The hover at a pixel: the layout's mark under it, or the cartesian series' point. */
    const hoverOf = (x: number, y: number): Hover | null => {
        const current = view();
        if (!current.layout) {
            const ready = hitReady();
            if (!ready) warmIndexes();
            return hoverAt(current, data, x, y, ready);
        }
        const { plot } = current;
        if (
            x < plot.x ||
            x > plot.x + plot.width ||
            y < plot.y ||
            y > plot.y + plot.height
        ) {
            return null;
        }
        const mark = current.layout.hit(x, y);
        return { x, y, target: mark ? targetOf(mark) : null };
    };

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
        if (wheelDelta !== 0 && chartLayout?.wheel) {
            const context = gestureContext();
            if (
                context &&
                chartLayout.wheel(context, wheelX, wheelY, wheelDelta)
            ) {
                wheelDelta = 0;
                layoutWheeled = true;
            }
        }
        if (drag?.press && drag.moved) {
            drag.press.move(drag.x, drag.y);
        }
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
        // no hit test during a zoom: a step would query the points under the pointer for a
        // crosshair nobody reads mid-gesture (at 10 M points, tens of ms a step); it comes back
        // when the gesture ends (Epic E, decision 58)
        if (pointer && !drag && !zooming) {
            setHover(hoverOf(pointer.x, pointer.y));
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
        const context =
            layoutWheeled && chartLayout?.wheelEnd
                ? gestureContext()
                : undefined;
        layoutWheeled = false;
        const axis = context ? undefined : zoomAxis();
        if (context) chartLayout?.wheelEnd?.(context);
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
        if (pointer) schedule();
    };

    // The model and the data are listened to only while someone listens to the engine or an
    // element is attached: an engine nobody uses holds no subscription (a React root mounted
    // twice by StrictMode, or dropped, leaks nothing).
    let users = 0;
    let stopSources: (() => void) | undefined;
    // an animated layout (a force simulation) steps on the host's frames while it moves, and
    // starts again when the model or the data change (a pin, new nodes)
    let stepFrame: number | undefined;
    const stepLoop = () => {
        stepFrame = undefined;
        if (!chartLayout?.step || !host || users === 0) return;
        const moving = chartLayout.step();
        emit("view");
        if (moving) stepFrame = host.requestFrame(stepLoop);
    };
    const startStepping = () => {
        if (chartLayout?.step && host && users > 0 && stepFrame === undefined) {
            stepFrame = host.requestFrame(stepLoop);
        }
    };
    const stopStepping = () => {
        if (stepFrame !== undefined) host?.cancelFrame(stepFrame);
        stepFrame = undefined;
    };
    const onSourceChange = () => {
        emit("view");
        if (pointer) schedule();
        startStepping();
        warmIndexes();
    };
    /** bumped by `destroy`: releases handed out before it are spent */
    let epoch = 0;
    const retain = () => {
        const at = epoch;
        users += 1;
        if (users === 1) {
            const stopModel = model.subscribe((event) => {
                onSourceChange();
                const own = chartLayout?.announce?.(event, data);
                const next =
                    own === undefined
                        ? announcementOf(
                              event,
                              data,
                              chartLayout
                                  ? (point) =>
                                        view().layout?.markOf(point)?.fields
                                  : undefined,
                          )
                        : own && { ...own, meta: event.meta };
                if (next) {
                    announcement = next;
                    emit("announcement");
                }
            });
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
                // nobody reads the hover any more: no idle work for it
                stopWarming?.();
                stopWarming = undefined;
            }
        };
    };

    /** The focused point, when it is on a visible series and inside its data. */
    const focusedPoint = (): PointRef | null => {
        const point = model.get("focused-point");
        if (!point) return null;
        const series = model.get("series-by", { id: point.seriesId });
        const stored = data.get(point.seriesId);
        if (!series || series.hidden || !stored) return null;
        return point.index < stored.length ? point : null;
    };

    const focusTarget = (): FocusTarget | null => {
        const point = focusedPoint();
        const current = view();
        if (
            focusCache &&
            focusCache.view === current &&
            (focusCache.point === point ||
                (point !== null &&
                    focusCache.point?.seriesId === point.seriesId &&
                    focusCache.point.index === point.index))
        ) {
            return focusCache.target;
        }
        let target: FocusTarget | null = null;
        const mark = point ? current.layout?.markOf(point) : undefined;
        if (point && mark) {
            const { plot } = current;
            target = Object.freeze({
                seriesId: point.seriesId,
                index: point.index,
                x: data.get(point.seriesId)?.x[point.index] ?? point.index,
                y: mark.value,
                px: mark.x,
                py: mark.y,
                inPlot:
                    mark.x >= plot.x &&
                    mark.x <= plot.x + plot.width &&
                    mark.y >= plot.y &&
                    mark.y <= plot.y + plot.height,
            });
            focusCache = { point, view: current, target };
            return target;
        }
        // the series' axes from its descriptor: a layout's cartesian series (candles, boxes) has
        // no series view, and its focused point may be inside an aggregated mark
        const series = point
            ? model.get("series-by", { id: point.seriesId })
            : undefined;
        const stored = point ? data.get(point.seriesId) : undefined;
        if (point && series && stored) {
            const xScale = current.axisBy[series.xAxisId]?.scale;
            const yScale = current.axisBy[series.yAxisId]?.scale;
            if (xScale && yScale) {
                const x = stored.x[point.index] as number;
                const y = stored.y[point.index] as number;
                const px =
                    xScale.kind === "band"
                        ? xScale.position(point.index) + xScale.bandwidth / 2
                        : xScale.map(x);
                const py =
                    yScale.kind === "band"
                        ? yScale.position(point.index) + yScale.bandwidth / 2
                        : yScale.map(y);
                const { plot } = current;
                target = Object.freeze({
                    seriesId: point.seriesId,
                    index: point.index,
                    x,
                    y,
                    px,
                    py,
                    inPlot:
                        px >= plot.x &&
                        px <= plot.x + plot.width &&
                        py >= plot.y &&
                        py <= plot.y + plot.height,
                });
            }
        }
        focusCache = { point, view: current, target };
        return target;
    };

    /** Pans the focused point's x axis, when it is zoomed, to bring the point into view. */
    const bringIntoView = (point: PointRef) => {
        const series = model.get("series-by", { id: point.seriesId });
        const stored = data.get(point.seriesId);
        if (!series || !stored) return;
        const domain = model.get("viewport")[series.xAxisId];
        if (!domain) return;
        const x = stored.x[point.index] as number;
        const span = domain[1] - domain[0];
        const margin = span * KEY_PAN;
        let by = 0;
        if (x < domain[0]) by = x - domain[0] - margin;
        else if (x > domain[1]) by = x - domain[1] + margin;
        if (by !== 0) {
            model.run(
                "viewport.pan",
                { axisId: series.xAxisId, by },
                { meta: KEYBOARD_META },
            );
        }
    };

    /** Runs a key's action through the model (keyboard commands carry `KEYBOARD_META`). */
    const keymap = () =>
        chartLayout?.keymap?.(layout.direction) ?? keymapFor(layout.direction);

    const runKey = (action: KeyAction) => {
        const options = { meta: KEYBOARD_META };
        const point = focusedPoint();
        const current = chartLayout?.key ? view() : undefined;
        if (chartLayout?.key && current?.layout) {
            const target = chartLayout.key({
                action,
                focused: point && current.layout.markOf(point) ? point : null,
                view: current.layout,
                input: layoutInput(current),
                run: (command, payload) =>
                    model.run(command as never, payload as never, options),
            });
            if (target === null) return;
            if (target) {
                model.run("point.focus", target, options);
                return;
            }
        }
        switch (action) {
            case "zoom-in":
            case "zoom-out":
            case "pan-forward":
            case "pan-back": {
                const axis = zoomAxis();
                if (!axis || axis.scale.kind === "band") return;
                const [d0, d1] = axis.domain;
                if (action === "pan-forward" || action === "pan-back") {
                    const by = (d1 - d0) * KEY_PAN;
                    model.run(
                        "viewport.pan",
                        {
                            axisId: axis.axisId,
                            by: action === "pan-forward" ? by : -by,
                        },
                        options,
                    );
                    return;
                }
                const target = point ? focusTarget() : null;
                const around = target?.inPlot ? target.x : (d0 + d1) / 2;
                model.run(
                    "viewport.zoom",
                    {
                        axisId: axis.axisId,
                        factor: action === "zoom-in" ? KEY_ZOOM : 1 / KEY_ZOOM,
                        around,
                    },
                    options,
                );
                return;
            }
            case "select":
            case "add-to-selection":
                if (!point) return;
                model.run(
                    action === "select" ? "selection.set" : "selection.add",
                    { points: [point] },
                    options,
                );
                return;
            case "clear":
                if (model.get("brush")) {
                    model.run("brush.clear", {}, options);
                } else if (model.get("focused-point")) {
                    model.run("point.blur", {}, options);
                }
                return;
            default: {
                const current = view();
                const context: KeyTargetContext = {
                    data,
                    series: model.get("visible-series"),
                    domainOf: (series) => {
                        const axis = current.axisBy[series.xAxisId];
                        return axis && axis.scale.kind !== "band"
                            ? axis.domain
                            : undefined;
                    },
                    focused: point,
                };
                const target = keyTarget(action as NavigationAction, context);
                if (!target) return;
                const result = model.run("point.focus", target, options);
                if (result.ok) bringIntoView(target);
            }
        }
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
        startStepping();
        warmIndexes();

        const onWheel = (event: WheelEvent) => {
            event.preventDefault();
            const at = local(element, event);
            wheelX = at.x;
            wheelY = at.y;
            wheelDelta +=
                event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
            if (!zooming) setHover(null);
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
                    // no hit test while the zoom runs (decision 58), as for the wheel
                    setHover(null);
                    setGesture(() => {
                        zooming = true;
                    });
                    return;
                }
            }
            if (event.button !== 0 || drag) return;
            const axis = zoomAxis();
            (element as HTMLElement).setPointerCapture?.(event.pointerId);
            const context = chartLayout?.press ? gestureContext() : undefined;
            const press = context
                ? (chartLayout?.press?.(
                      context,
                      at.x,
                      at.y,
                      context.view.hit(at.x, at.y),
                  ) ?? undefined)
                : undefined;
            drag = {
                pointerId: event.pointerId,
                mode: press ? "layout" : event.shiftKey ? "brush" : "pan",
                ...(press ? { press } : {}),
                y: at.y,
                startX: at.x,
                startY: at.y,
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
                drag.y = at.y;
                if (
                    !drag.moved &&
                    (Math.abs(at.x - drag.startX) > CLICK_SLOP ||
                        (drag.press &&
                            Math.abs(at.y - drag.startY) > CLICK_SLOP))
                ) {
                    setGesture(() => {
                        (drag as Drag).moved = true;
                    });
                    setHover(null);
                }
            }
            schedule();
        };
        const onPointerUp = (event: PointerEvent, cancelled = false) => {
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
            if (current.moved && current.press) {
                if (cancelled && current.press.cancel) current.press.cancel();
                else current.press.end(current.x, current.y);
            } else if (current.moved && axis && current.mode !== "layout") {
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
            } else if (!current.moved && hitReady()) {
                // a click before the hit test is ready selects nothing and keeps the selection
                const target =
                    hoverOf(current.x, local(element, event).y)?.target ?? null;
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
        const onDoubleClick = (event: MouseEvent) => {
            const context = chartLayout?.activate
                ? gestureContext()
                : undefined;
            if (context) {
                const at = local(element, event);
                if (
                    chartLayout?.activate?.(
                        context,
                        context.view.hit(at.x, at.y),
                    )
                )
                    return;
            }
            model.run("viewport.reset", {});
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.ctrlKey || event.metaKey || event.altKey) return;
            const action = actionFor(keymap(), event.key, event.shiftKey);
            if (!action) return;
            event.preventDefault();
            if (focused && !focusVisible) {
                // a key after a click: the focus is the keyboard's now
                focusVisible = true;
                emit("focus");
            }
            runKey(action);
        };
        const onFocus = () => {
            focused = true;
            focusVisible = element.matches?.(":focus-visible") ?? false;
            emit("focus");
        };
        const onBlur = () => {
            if (!focused) return;
            focused = false;
            focusVisible = false;
            emit("focus");
        };

        element.addEventListener("wheel", onWheel as EventListener, {
            passive: false,
        });
        element.addEventListener("pointerdown", onPointerDown as EventListener);
        element.addEventListener("pointermove", onPointerMove as EventListener);
        element.addEventListener("pointerup", onPointerUp as EventListener);
        const onPointerCancel = (event: PointerEvent) =>
            onPointerUp(event, true);
        element.addEventListener(
            "pointercancel",
            onPointerCancel as EventListener,
        );
        element.addEventListener("pointerleave", onPointerLeave);
        element.addEventListener("dblclick", onDoubleClick as EventListener);
        element.addEventListener("keydown", onKeyDown as EventListener);
        element.addEventListener("focus", onFocus);
        element.addEventListener("blur", onBlur);
        return () => {
            element.removeEventListener("keydown", onKeyDown as EventListener);
            element.removeEventListener("focus", onFocus);
            element.removeEventListener("blur", onBlur);
            if (focused) {
                focused = false;
                focusVisible = false;
                emit("focus");
            }
            release();
            if (users === 0) {
                stopStepping();
                stopWarming?.();
                stopWarming = undefined;
            }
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
                onPointerCancel as EventListener,
            );
            element.removeEventListener("pointerleave", onPointerLeave);
            element.removeEventListener(
                "dblclick",
                onDoubleClick as EventListener,
            );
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
                        // a layout runs at the first size (none before it): an animated one
                        // starts stepping then
                        startStepping();
                        warmIndexes();
                    }
                    return { ok: true, value: null };
                }
                case "hover-at": {
                    const at = payload as { x: number; y: number };
                    pointer = at;
                    setHover(hoverOf(at.x, at.y));
                    return { ok: true, value: null };
                }
                case "clear-hover":
                    pointer = null;
                    setHover(null);
                    return { ok: true, value: null };
                case "key": {
                    const press = payload as { key: string; shift?: boolean };
                    const action = actionFor(
                        keymap(),
                        press.key,
                        press.shift ?? false,
                    );
                    if (!action) {
                        return {
                            ok: false,
                            error: {
                                code: "not_found",
                                message: `No key "${press.key}" in the keymap`,
                                path: "/key",
                            },
                        };
                    }
                    runKey(action);
                    return { ok: true, value: null };
                }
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
                case "keymap":
                    return keymap();
                case "focused-point":
                    return focusTarget();
                case "announcement":
                    return announcement;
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
                case "pressing":
                    return drag?.moved === true && drag.mode === "layout";
                case "focused":
                    return focused;
                case "focus-visible":
                    return focusVisible;
                case "hit-ready":
                    return hitReady();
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
                stopStepping();
                stopWarming?.();
                stopWarming = undefined;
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
