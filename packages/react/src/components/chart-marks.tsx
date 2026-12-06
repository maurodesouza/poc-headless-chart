import type { Mark } from "@poc/chart";
import * as React from "react";
import { useEngineValue, useModelValue } from "../hooks/internal.ts";
import { useChartLayout } from "../hooks/use-chart-layout.ts";
import { MemoCall } from "../utils/memo-call.tsx";
import {
    dataAttributes,
    type SvgPartProps,
    useRenderElement,
} from "../utils/use-render.ts";
import { ChartMark } from "./chart-mark.tsx";

/** The marks layer's state. */
export interface ChartMarksState {
    readonly count: number;
}

export type ChartMarksProps = SvgPartProps<ChartMarksState, SVGGElement> & {
    /** only this series' marks */
    seriesId?: string;
    /** only the marks of this part (`"volume"`, `"outlier"`); `null`: only those of none */
    part?: string | null;
    /** only the selected marks: a canvas-drawn layout's selection in the DOM */
    selected?: boolean;
    /** only the hovered mark: a canvas-drawn layout's hover in the DOM */
    hovered?: boolean;
    /** called per mark (default: a bare `Chart.Mark`); a stable function re-renders the fewest */
    children?: (mark: Mark) => React.ReactNode;
};

const defaultMark = (mark: Mark) => <ChartMark mark={mark} />;

/**
 * `Chart.Marks`: a `g` with one `Chart.Mark` (or the app's children) per mark of the chart's
 * layout, in drawing order.
 */
export function ChartMarks(props: ChartMarksProps): React.ReactElement {
    const { seriesId, part, selected, hovered, children, ...rest } = props;
    const layout = useChartLayout();
    const hover = useEngineValue(["hover"], (engine) =>
        hovered ? (engine.get("hover")?.target ?? null) : undefined,
    );
    const selection = useModelValue((state) =>
        selected ? state.selection : undefined,
    );
    const marks = React.useMemo(() => {
        const all = layout?.marks ?? [];
        if (hover !== undefined) {
            const mark = hover ? layout?.markOf(hover) : undefined;
            return mark ? [mark] : [];
        }
        if (selection) {
            return selection.flatMap((point) => {
                const mark = layout?.markOf(point);
                return mark ? [mark] : [];
            });
        }
        if (seriesId === undefined && part === undefined) return all;
        return all.filter(
            (mark) =>
                (seriesId === undefined || mark.seriesId === seriesId) &&
                (part === undefined || (mark.part ?? null) === part),
        );
    }, [layout, selection, hover, seriesId, part]);
    const render = children ?? defaultMark;
    return useRenderElement("g", rest, {
        state: { count: marks.length },
        props: {
            ...dataAttributes({ "chart-part": "marks" }),
            children: marks.map((mark) => (
                <MemoCall
                    key={`${mark.seriesId}\u0000${mark.index}\u0000${mark.part ?? ""}`}
                    render={render}
                    args={[mark]}
                />
            )),
        },
    });
}
