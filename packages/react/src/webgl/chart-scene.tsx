import {
    createScenePainter,
    type SceneChartLayout,
    type ScenePainter,
    type SceneStyle,
    type WebglHost,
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

/** The scene canvas' state: the gesture under way. */
export type ChartSceneState = ChartGesture;

interface ChartSceneOwnProps {
    /** the chart's scene layout (the same object given to `Chart.Root`) */
    layout: SceneChartLayout;
    /** the scene's colours, the app's (a new object repaints) */
    sceneStyle: SceneStyle;
    host?: WebglHost;
    /** receives the painter (its `stats()`, `repaint()`), and null on unmount */
    painterRef?: React.Ref<ScenePainter | null>;
}

export type ChartSceneProps = ChartSceneOwnProps &
    HtmlPartProps<ChartSceneState, HTMLCanvasElement, keyof ChartSceneOwnProps>;

function setRef<T>(ref: React.Ref<T | null> | undefined, value: T | null) {
    if (typeof ref === "function") ref(value);
    else if (ref) ref.current = value;
}

/**
 * `ChartScene` (`@poc/chart-react/webgl`): a `canvas` over the whole root the core's scene
 * painter draws a 3D scene on (points, surfaces), under `Chart.Plot`, which takes the gestures
 * and draws the cube's axes, the hovered, selected and focused points in SVG. It has no
 * accessible content: the marks, the announcements and the data table carry the chart.
 */
export function ChartScene(props: ChartSceneProps): React.ReactElement {
    const { layout, sceneStyle, host, painterRef, ...rest } = props;
    const { engine } = useChartContext();
    const optionsRef = React.useRef({ layout, sceneStyle, host, painterRef });
    optionsRef.current = { layout, sceneStyle, host, painterRef };
    const holder = React.useRef<ScenePainter | null>(null);

    const attach = React.useCallback(
        (element: HTMLCanvasElement | null) => {
            if (!element) return;
            const current = optionsRef.current;
            const painter = createScenePainter({
                engine,
                layout: current.layout,
                canvas: element,
                style: current.sceneStyle,
                ...(current.host ? { host: current.host } : {}),
            });
            holder.current = painter;
            setRef(current.painterRef, painter);
            return () => {
                painter.destroy();
                holder.current = null;
                setRef(current.painterRef, null);
            };
        },
        [engine],
    );

    React.useEffect(() => {
        holder.current?.setStyle(sceneStyle);
    }, [sceneStyle]);

    const gesture = useChartGesture();
    return useRenderElement("canvas", rest, {
        state: gesture,
        ref: attach as React.Ref<Element>,
        props: {
            ...dataAttributes({ "chart-part": "scene" }),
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
