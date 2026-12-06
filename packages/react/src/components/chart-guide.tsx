import { type Guide, markPath } from "@poc/chart";
import type * as React from "react";
import {
    dataAttributes,
    type SvgPartProps,
    useRenderElement,
} from "../utils/use-render.ts";

/** A guide's state. */
export interface ChartGuideState {
    readonly guide: Guide;
}

export type ChartGuideProps = SvgPartProps<
    ChartGuideState,
    SVGPathElement,
    "d"
> & {
    guide: Guide;
};

/**
 * `Chart.Guide`: one guide of the chart's layout as a `path` (a ring, a spoke, a band, a tick, a
 * radar's area, a needle, a 3D axis), `data-kind` naming it.
 */
export function ChartGuide(props: ChartGuideProps): React.ReactElement {
    const { guide, ...rest } = props;
    return useRenderElement("path", rest, {
        state: { guide },
        props: {
            ...dataAttributes({
                "chart-part": "guide",
                kind: guide.kind,
                index: guide.index,
                "series-id": guide.seriesId,
            }),
            d: markPath(guide.shape),
        },
    });
}
