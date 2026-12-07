import type { SeriesKind } from "@poc/chart";
import {
    createWebglPainter,
    type WebglHost,
    type WebglPainter,
} from "@poc/chart/webgl";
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

/** The WebGL canvas' state: the gesture under way. */
export type ChartWebglState = ChartGesture;

interface ChartWebglOwnProps {
    /** only the series of these kinds (read on mount); default scatter and line */
    kind?: SeriesKind | readonly SeriesKind[];
    /** frames, pixel ratio, theme, style and the WebGL context; default: the canvas' window */
    host?: WebglHost;
    /** receives the painter (its `paint-stats`, `run("refresh-tokens")`), and null on unmount */
    painterRef?: React.Ref<WebglPainter | null>;
}

export type ChartWebglProps = ChartWebglOwnProps &
    HtmlPartProps<ChartWebglState, HTMLCanvasElement, keyof ChartWebglOwnProps>;

function setRef<T>(ref: React.Ref<T | null> | undefined, value: T | null) {
    if (typeof ref === "function") ref(value);
    else if (ref) ref.current = value;
}

/**
 * `ChartWebgl` (`@poc/chart-react/webgl`, the opt-in entry): a `canvas` over the whole root that
 * the core's WebGL painter draws the scatter and line series on, from the chart's data uploaded
 * once and zoomed by uniforms. Like `ChartCanvas` it takes no input and has no accessible
 * content: `Chart.Plot` over it takes the gestures and draws the hovered, selected and focused
 * points. Styled by the same CSS custom properties as the canvas' token mode.
 */
export function ChartWebgl(props: ChartWebglProps): React.ReactElement {
    const { host, painterRef, kind, ...rest } = props;
    const { engine, model, data } = useChartContext();
    const optionsRef = React.useRef({ host, painterRef, kind });
    optionsRef.current = { host, painterRef, kind };

    // biome-ignore lint/correctness/useExhaustiveDependencies: a new data store attaches a new painter, as before
    const attach = React.useCallback(
        (element: HTMLCanvasElement | null) => {
            if (!element) return;
            const {
                host: givenHost,
                painterRef: givenRef,
                kind: kinds,
            } = optionsRef.current;
            const painter = createWebglPainter({
                engine,
                model,
                canvas: element,
                ...(givenHost ? { host: givenHost } : {}),
                ...(kinds !== undefined ? { kind: kinds } : {}),
            });
            setRef(givenRef, painter);
            return () => {
                painter.destroy();
                setRef(givenRef, null);
            };
        },
        [engine, model, data],
    );

    const gesture = useChartGesture();
    return useRenderElement("canvas", rest, {
        state: gesture,
        ref: attach as React.Ref<Element>,
        props: {
            ...dataAttributes({ "chart-part": "webgl" }),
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
