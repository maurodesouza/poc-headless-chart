// An axis as a straight line from values to pixels (linear and time scales): what a renderer that
// transforms instead of recomputing needs (the canvas' zoom preview, WebGL's uniforms).
import type { AxisView } from "../engine/engine-types.ts";

/** pixel = p0 + a × (value − d0), CSS pixels. */
export interface AxisLine {
    readonly d0: number;
    readonly p0: number;
    readonly a: number;
}

/** The axis' line, or undefined for a band axis or an empty domain. */
export function axisLine(axis: AxisView): AxisLine | undefined {
    if (axis.scale.kind === "band") return undefined;
    const [d0, d1] = axis.domain;
    if (d1 === d0) return undefined;
    const p0 = axis.scale.map(d0);
    return { d0, p0, a: (axis.scale.map(d1) - p0) / (d1 - d0) };
}
