import {
    createWorkerPainter,
    type WorkerPainter,
    type WorkerPainterHost,
    type WorkerPort,
} from "@poc/chart/worker";
import * as React from "react";
import { useChartContext } from "../hooks/internal.ts";
import {
    type ChartGesture,
    useChartGesture,
} from "../hooks/use-chart-gesture.ts";
import {
    dataAttributes,
    type HtmlPartProps,
    useRenderElement,
} from "../utils/use-render.ts";

/** The worker canvas' state: the gesture under way. */
export type ChartWorkerCanvasState = ChartGesture;

interface ChartWorkerCanvasOwnProps {
    /**
     * Starts the worker, a script calling `serveWorkerPainter(self)` (read on mount); undefined:
     * the canvas painter paints on the main thread
     */
    worker: () => WorkerPort | undefined;
    /** frames, pixel ratio, theme, style and colours; default: the canvas' window */
    host?: WorkerPainterHost;
    /** receives the painter (its `paint-stats`, `run("refresh-tokens")`), and null on unmount */
    painterRef?: React.Ref<WorkerPainter | null>;
}

export type ChartWorkerCanvasProps = ChartWorkerCanvasOwnProps &
    HtmlPartProps<
        ChartWorkerCanvasState,
        HTMLCanvasElement,
        keyof ChartWorkerCanvasOwnProps
    >;

function setRef<T>(ref: React.Ref<T | null> | undefined, value: T | null) {
    if (typeof ref === "function") ref(value);
    else if (ref) ref.current = value;
}

/**
 * `ChartWorkerCanvas` (`@poc/chart-react/worker`, the opt-in entry): a `canvas` over the whole root
 * handed to a worker that paints the scatter series (the core's worker painter), so the main
 * thread keeps only the engine, the DOM marks and one small message per frame. Like
 * `ChartCanvas` it takes no input and has no accessible content. Styled by the canvas' token mode.
 * A canvas is handed to a worker once: when React detaches and attaches the same element again
 * in the same task (Strict Mode), the painter is kept. The engine, model and data never change
 * under it: `Chart.Root` reads them on mount only (a new chart is a remount, a new element).
 */
export function ChartWorkerCanvas(
    props: ChartWorkerCanvasProps,
): React.ReactElement {
    const { host, painterRef, worker, ...rest } = props;
    const { engine, model, data } = useChartContext();
    const optionsRef = React.useRef({ host, painterRef, worker });
    optionsRef.current = { host, painterRef, worker };
    const mounted = React.useRef<
        | {
              element: HTMLCanvasElement;
              painter: WorkerPainter;
              release?: ReturnType<typeof setTimeout>;
          }
        | undefined
    >(undefined);

    const attach = React.useCallback(
        (element: HTMLCanvasElement | null) => {
            if (!element) return;
            const options = optionsRef.current;
            const kept = mounted.current;
            if (kept?.element === element && kept.release !== undefined) {
                clearTimeout(kept.release);
                kept.release = undefined;
            } else {
                kept?.painter.destroy();
                mounted.current = {
                    element,
                    painter: createWorkerPainter({
                        engine,
                        model,
                        data,
                        canvas: element,
                        worker: options.worker,
                        ...(options.host ? { host: options.host } : {}),
                    }),
                };
            }
            const current = mounted.current;
            setRef(options.painterRef, current?.painter ?? null);
            return () => {
                setRef(optionsRef.current.painterRef, null);
                if (!current) return;
                current.release = setTimeout(() => {
                    current.painter.destroy();
                    if (mounted.current === current)
                        mounted.current = undefined;
                });
            };
        },
        [engine, model, data],
    );

    const gesture = useChartGesture();
    return useRenderElement("canvas", rest, {
        state: gesture,
        ref: attach as React.Ref<Element>,
        props: {
            ...dataAttributes({ "chart-part": "worker-canvas" }),
            "aria-hidden": true,
        },
        style: {
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            pointerEvents: "none",
        },
    });
}
