import type { SeriesKind } from "@poc/chart";
import {
    type CanvasHost,
    type CanvasPainter,
    createCanvasPainter,
    type PaintFunction,
} from "@poc/chart/canvas";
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

/** The canvas' state: the gesture under way. */
export type ChartCanvasState = ChartGesture;

interface ChartCanvasOwnProps {
    /** paint function mode: draws each series; default token mode (`paintMark`) */
    paint?: PaintFunction;
    /** only the series of these kinds (read on mount); default: every series */
    kind?: SeriesKind | readonly SeriesKind[];
    /** frames, pixel ratio, theme and style; default: the canvas' window (read on mount) */
    host?: CanvasHost;
    /** receives the painter (its `paint-stats`, `run("refresh-tokens")`), and null on unmount */
    painterRef?: React.Ref<CanvasPainter | null>;
    /**
     * From how many scatter points the painter paints progressively (exact frames a chunk at a
     * time, gesture steps from a density pyramid); default 2 000 000, `false` never (read on
     * mount)
     */
    progressive?: number | false;
}

export type ChartCanvasProps = ChartCanvasOwnProps &
    HtmlPartProps<
        ChartCanvasState,
        HTMLCanvasElement,
        keyof ChartCanvasOwnProps
    >;

function setRef<T>(ref: React.Ref<T | null> | undefined, value: T | null) {
    if (typeof ref === "function") ref(value);
    else if (ref) ref.current = value;
}

/**
 * `ChartCanvas` (`@poc/chart-react/canvas`, the opt-in entry): a `canvas` over the whole root
 * the core's painter draws the series on, under `Chart.Plot`. It takes no pointer input: the plot
 * over it takes the gestures, and the hovered, selected and focused points are drawn there, in
 * SVG. The look comes from CSS custom properties on the canvas (token mode: give it a class that
 * sets `--chart-series-<id>-color`, ...) or from `paint`. The painter draws on the engine's
 * changes itself, never through a React render.
 */
export function ChartCanvas(props: ChartCanvasProps): React.ReactElement {
    const { paint, host, painterRef, kind, progressive, ...rest } = props;
    const { engine, model, data } = useChartContext();
    const paintRef = React.useRef(paint);
    paintRef.current = paint;
    const optionsRef = React.useRef({ host, painterRef, kind, progressive });
    optionsRef.current = { host, painterRef, kind, progressive };
    const painterHolder = React.useRef<CanvasPainter | null>(null);

    const attach = React.useCallback(
        (element: HTMLCanvasElement | null) => {
            if (!element) return;
            const {
                host: givenHost,
                painterRef: givenRef,
                kind: kinds,
                progressive: from,
            } = optionsRef.current;
            const painter = createCanvasPainter({
                engine,
                model,
                data,
                canvas: element,
                ...(from !== undefined ? { progressive: from } : {}),
                ...(givenHost ? { host: givenHost } : {}),
                ...(paintRef.current ? { paint: paintRef.current } : {}),
                ...(kinds !== undefined ? { kind: kinds } : {}),
            });
            painterHolder.current = painter;
            setRef(givenRef, painter);
            return () => {
                painter.destroy();
                painterHolder.current = null;
                setRef(givenRef, null);
            };
        },
        [engine, model, data],
    );

    // a new paint function (or none: token mode) draws at once; a stable one never repaints
    React.useEffect(() => {
        painterHolder.current?.run("set-paint", { paint });
    }, [paint]);

    const gesture = useChartGesture();
    return useRenderElement("canvas", rest, {
        state: gesture,
        ref: attach as React.Ref<Element>,
        props: {
            ...dataAttributes({
                "chart-part": "canvas",
                mode: paint ? "paint" : "tokens",
            }),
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
