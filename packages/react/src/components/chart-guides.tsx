import {
    type Guide,
    isBufferView,
    type LayoutView,
    relativeTransform,
    sameLayoutSpace,
} from "@poc/chart";
import * as React from "react";
import { useChartGesture } from "../hooks/use-chart-gesture.ts";
import { useChartLayout } from "../hooks/use-chart-layout.ts";
import { MemoCall } from "../utils/memo-call.tsx";
import {
    dataAttributes,
    type SvgPartProps,
    useRenderElement,
} from "../utils/use-render.ts";
import { ChartGuide } from "./chart-guide.tsx";

/** The guides layer's state. */
export interface ChartGuidesState {
    readonly count: number;
}

export type ChartGuidesProps = SvgPartProps<ChartGuidesState, SVGGElement> & {
    /** only the guides of this kind (`"ring"`, `"spoke"`, ...) */
    kind?: string;
    /** called per guide (default: a bare `Chart.Guide`); its labels are the app's */
    children?: (guide: Guide) => React.ReactNode;
};

const defaultGuide = (guide: Guide) => <ChartGuide guide={guide} />;

/** `Chart.Guides`: a `g` with one `Chart.Guide` (or the app's children) per guide of the layout. */
export function ChartGuides(props: ChartGuidesProps): React.ReactElement {
    const { kind, children, ...rest } = props;
    const current = useChartLayout();
    const gesture = useChartGesture();
    // as `Chart.Marks` (Epic H): during a zoom, a pan or a layout's drag the guides drawn at rest
    // stay, and one transform on the layer follows the viewport; they are drawn again at rest
    const rest$ = React.useRef<LayoutView | undefined>(undefined);
    const atRest = rest$.current;
    const step =
        (gesture.zooming || gesture.panning || gesture.pressing) &&
        current !== undefined &&
        isBufferView(current) &&
        atRest !== undefined &&
        isBufferView(atRest) &&
        sameLayoutSpace(atRest, current)
            ? relativeTransform(atRest.transform, current.transform)
            : undefined;
    if (!step) rest$.current = current;
    const layout = step ? atRest : current;
    const guides = React.useMemo(
        () =>
            (layout?.guides ?? []).filter(
                (guide) => kind === undefined || guide.kind === kind,
            ),
        [layout, kind],
    );
    const render = children ?? defaultGuide;
    return useRenderElement("g", rest, {
        state: { count: guides.length },
        props: {
            ...dataAttributes({ "chart-part": "guides" }),
            ...(step
                ? {
                      transform: `matrix(${step.x.k} 0 0 ${step.y.k} ${step.x.t} ${step.y.t})`,
                  }
                : {}),
            children: guides.map((guide) => (
                <MemoCall
                    key={`${guide.kind}\u0000${guide.index}\u0000${guide.seriesId ?? ""}`}
                    render={render}
                    args={[guide]}
                />
            )),
        },
    });
}
