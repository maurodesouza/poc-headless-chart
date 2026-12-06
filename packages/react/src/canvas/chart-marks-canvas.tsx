import type { Mark } from "@poc/chart";
import {
    type CanvasHost,
    createMarksPainter,
    type MarkStyle,
    type MarksPainter,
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

/** The marks canvas' state: the gesture under way. */
export type ChartMarksCanvasState = ChartGesture;

interface ChartMarksCanvasOwnProps {
    /** a mark's look, or null to skip it; a new function repaints, a stable one never does */
    markStyle: (mark: Mark) => MarkStyle | null;
    /** frames and pixel ratio; default: the canvas' window (read on mount) */
    host?: CanvasHost;
    /** receives the painter (its `stats()`), and null on unmount */
    painterRef?: React.Ref<MarksPainter | null>;
}

export type ChartMarksCanvasProps = ChartMarksCanvasOwnProps &
    HtmlPartProps<
        ChartMarksCanvasState,
        HTMLCanvasElement,
        keyof ChartMarksCanvasOwnProps
    >;

function setRef<T>(ref: React.Ref<T | null> | undefined, value: T | null) {
    if (typeof ref === "function") ref(value);
    else if (ref) ref.current = value;
}

/**
 * `ChartMarksCanvas` (`@poc/chart-react/canvas`): a `canvas` over the whole root the core's
 * marks painter draws a layout's marks on (a large network, a dense heatmap), under `Chart.Plot`.
 * The hovered, selected and focused marks stay in SVG over it (`Chart.Marks hovered`,
 * `Chart.Marks selected`, `Chart.FocusIndicator`). The look is the app's `markStyle`.
 */
export function ChartMarksCanvas(
    props: ChartMarksCanvasProps,
): React.ReactElement {
    const { markStyle, host, painterRef, ...rest } = props;
    const { engine } = useChartContext();
    const styleRef = React.useRef(markStyle);
    styleRef.current = markStyle;
    const optionsRef = React.useRef({ host, painterRef });
    optionsRef.current = { host, painterRef };
    const painterHolder = React.useRef<MarksPainter | null>(null);

    const attach = React.useCallback(
        (element: HTMLCanvasElement | null) => {
            if (!element) return;
            const { host: givenHost, painterRef: givenRef } =
                optionsRef.current;
            const painter = createMarksPainter({
                engine,
                canvas: element,
                style: (mark) => styleRef.current(mark),
                ...(givenHost ? { host: givenHost } : {}),
            });
            painterHolder.current = painter;
            setRef(givenRef, painter);
            return () => {
                painter.destroy();
                painterHolder.current = null;
                setRef(givenRef, null);
            };
        },
        [engine],
    );

    React.useEffect(() => {
        void markStyle;
        painterHolder.current?.repaint();
    }, [markStyle]);

    const gesture = useChartGesture();
    return useRenderElement("canvas", rest, {
        state: gesture,
        ref: attach as React.Ref<Element>,
        props: {
            ...dataAttributes({ "chart-part": "marks-canvas" }),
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
