// The view transform of a family drawn on two cartesian axes (Epic G): its marks are buffers in
// data space, and its axes as drawn now map them to pixels, so the engine's own zoom and pan (the
// viewport commands) are transform steps. A band axis has no straight map: the identity then.
import type { AxisView } from "../engine/engine-types.ts";
import {
    identityTransform,
    scaleTransform,
    type ViewTransform,
} from "./view-transform.ts";

/** The transform of the data space of two axes to the pixels they are drawn at now. */
export function cartesianTransform(
    axisBy: { readonly [axisId: string]: AxisView },
    xAxisId: string,
    yAxisId: string,
): ViewTransform {
    const x = axisBy[xAxisId]?.scale;
    const y = axisBy[yAxisId]?.scale;
    if (!x || !y || x.kind === "band" || y.kind === "band") {
        return identityTransform();
    }
    return scaleTransform(x, y);
}
