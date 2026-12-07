// The viewport as a transform (Epic G, #38): a layout places its marks once, in a layout space of
// its own (a cartesian series: its data values; a family: the pixels of its first layout, or a
// projection's plane), and a view transform maps that space to the measured element's pixels
// when drawing. A zoom or a pan changes the transform, never the layout. Each dimension maps
// on its own: a straight map (`k · value + t`) that a painter folds into a canvas transform or a
// WebGL uniform, or a curved one (a log axis) that a painter maps point by point.
import type { LinearScale } from "../scale/create-linear-scale.ts";
import type { LogScale } from "../scale/create-log-scale.ts";
import type { TimeScale } from "../scale/create-time-scale.ts";

/** One dimension of a view transform: layout units to pixels and back. */
export interface AxisTransform {
    /** `k · value + t` for every value (false: a curved map, such as a log axis) */
    readonly straight: boolean;
    /** pixels per layout unit (a curved map: at its domain's start, for sizes only) */
    readonly k: number;
    /** `k · value + t` (a uniform's offset) */
    readonly t: number;
    /**
     * a layout value and its pixel: a straight map is `pixel + k · (value - anchor)`, which keeps
     * its precision far from zero (a deep zoom into a time axis)
     */
    readonly anchor: number;
    readonly pixel: number;
    map(value: number): number;
    invert(pixel: number): number;
    /**
     * A log axis' map, straight in log space: `pixel + k · (log_base(sign · value) - anchor)`.
     * A GPU painter places the marks in log space once and keeps a pair of uniforms per step.
     */
    readonly log?: LogAxis;
}

/** A log axis as a straight map of its values' logarithms. */
export interface LogAxis {
    readonly base: number;
    /** -1 for a negative domain (the scale mirrors) */
    readonly sign: 1 | -1;
    readonly k: number;
    readonly anchor: number;
    readonly pixel: number;
}

/** A layout space's map to the element's pixels. */
export interface ViewTransform {
    readonly x: AxisTransform;
    readonly y: AxisTransform;
}

function straightAxis(k: number, anchor: number, at: number): AxisTransform {
    return Object.freeze({
        straight: true,
        k,
        t: at - k * anchor,
        anchor,
        pixel: at,
        map: (value: number) => at + k * (value - anchor),
        invert: (pixel: number) => anchor + (pixel - at) / k,
    });
}

const IDENTITY: ViewTransform = Object.freeze({
    x: straightAxis(1, 0, 0),
    y: straightAxis(1, 0, 0),
});

/** The transform of a layout drawn in pixels already. */
export function identityTransform(): ViewTransform {
    return IDENTITY;
}

/** `x · kx + tx`, `y · ky + ty`. */
export function affineTransform(
    kx: number,
    tx: number,
    ky: number,
    ty: number,
): ViewTransform {
    if (kx === 1 && tx === 0 && ky === 1 && ty === 0) return IDENTITY;
    return Object.freeze({
        x: straightAxis(kx, 0, tx),
        y: straightAxis(ky, 0, ty),
    });
}

/** A scale's map as a transform dimension: straight for linear and time, curved for log. */
export function scaleAxisTransform(
    scale: LinearScale | TimeScale | LogScale,
): AxisTransform {
    const [d0, d1] = scale.domain;
    const [r0, r1] = scale.range;
    if (scale.kind !== "log") {
        const k = d1 === d0 ? 0 : (r1 - r0) / (d1 - d0);
        return straightAxis(k, d0, r0);
    }
    const k = d1 === d0 ? 0 : (r1 - r0) / (d1 - d0);
    const sign = d0 < 0 && d1 < 0 ? -1 : 1;
    const l0 = Math.log(sign * d0) / Math.log(scale.base);
    const l1 = Math.log(sign * d1) / Math.log(scale.base);
    const log: LogAxis | undefined =
        l1 === l0 || !Number.isFinite(l0 + l1)
            ? undefined
            : Object.freeze({
                  base: scale.base,
                  sign,
                  k: (r1 - r0) / (l1 - l0),
                  anchor: l0,
                  pixel: r0,
              });
    return Object.freeze({
        straight: false,
        log,
        k,
        t: r0 - k * d0,
        anchor: d0,
        pixel: r0,
        map: (value: number) => scale.map(value),
        invert: (pixel: number) => scale.invert(pixel),
    });
}

/** The transform of two scales (a cartesian series' axes). */
export function scaleTransform(
    x: LinearScale | TimeScale | LogScale,
    y: LinearScale | TimeScale | LogScale,
): ViewTransform {
    return Object.freeze({
        x: scaleAxisTransform(x),
        y: scaleAxisTransform(y),
    });
}

/** Whether both dimensions are straight (a painter can fold the transform into one matrix). */
export function isStraight(transform: ViewTransform): boolean {
    return transform.x.straight && transform.y.straight;
}

/** Whether two transforms map every point the same. */
export function sameTransform(a: ViewTransform, b: ViewTransform): boolean {
    if (a === b) return true;
    if (!isStraight(a) || !isStraight(b)) return false;
    return (
        a.x.k === b.x.k && a.x.t === b.x.t && a.y.k === b.y.k && a.y.t === b.y.t
    );
}

/**
 * The straight transform that takes the pixels of `from` to the pixels of `to` (both straight):
 * what a renderer applies to a picture drawn under `from` to preview `to` (SVG's one transform
 * during a gesture). Undefined when either is curved or degenerate.
 */
export function relativeTransform(
    from: ViewTransform,
    to: ViewTransform,
): ViewTransform | undefined {
    if (!isStraight(from) || !isStraight(to)) return undefined;
    if (from.x.k === 0 || from.y.k === 0) return undefined;
    const kx = to.x.k / from.x.k;
    const ky = to.y.k / from.y.k;
    return affineTransform(
        kx,
        to.x.t - kx * from.x.t,
        ky,
        to.y.t - ky * from.y.t,
    );
}

/**
 * The factor a size drawn in layout units grows by (a rect's side, an arc's radius, a ribbon's
 * thickness): the geometric mean of the two dimensions' factors, exact when they are equal.
 */
export function sizeFactor(transform: ViewTransform): number {
    return Math.sqrt(Math.abs(transform.x.k * transform.y.k));
}

const pixelsCache = new WeakMap<ViewTransform, ViewTransform>();

/** The transform of a run whose y is pixels already (`MarkRun.yInPixels`): x mapped, y as it is. */
export function yInPixelsTransform(transform: ViewTransform): ViewTransform {
    let pinned = pixelsCache.get(transform);
    if (!pinned) {
        pinned = Object.freeze({ x: transform.x, y: IDENTITY.y });
        pixelsCache.set(transform, pinned);
    }
    return pinned;
}

/** The transform a run is drawn with. */
export function runTransform(
    transform: ViewTransform,
    run: { readonly yInPixels?: boolean },
): ViewTransform {
    return run.yInPixels ? yInPixelsTransform(transform) : transform;
}

/** Whether every curved dimension of a transform is a log axis (a GPU painter's log space). */
export function hasLogSpace(transform: ViewTransform): boolean {
    return (
        (transform.x.straight || transform.x.log !== undefined) &&
        (transform.y.straight || transform.y.log !== undefined)
    );
}

const logValue = (log: LogAxis) => {
    const ln = Math.log(log.base);
    return (value: number) =>
        log.sign * value > 0 ? Math.log(log.sign * value) / ln : Number.NaN;
};

/**
 * The map of a layout space into its log space (a log axis' values to their logarithms, a
 * straight axis' values as they are): what a painter places the marks with, once per axis kinds.
 */
export function logSpacePlacement(transform: ViewTransform): ViewTransform {
    const axis = (from: AxisTransform): AxisTransform => {
        if (from.straight || !from.log) return straightAxis(1, 0, 0);
        const map = logValue(from.log);
        const { base, sign } = from.log;
        return Object.freeze({
            straight: false,
            k: 1,
            t: 0,
            anchor: 0,
            pixel: 0,
            map,
            invert: (value: number) => sign * base ** value,
        });
    };
    return Object.freeze({ x: axis(transform.x), y: axis(transform.y) });
}

/** The straight transform from the log space of `logSpacePlacement` to pixels. */
export function logSpaceTransform(transform: ViewTransform): ViewTransform {
    const axis = (from: AxisTransform): AxisTransform =>
        from.straight || !from.log
            ? from
            : straightAxis(from.log.k, from.log.anchor, from.log.pixel);
    return Object.freeze({ x: axis(transform.x), y: axis(transform.y) });
}

/** A key of a transform's log axes (their base and sign): log space is placed again on a change. */
export function logSpaceKey(transform: ViewTransform): string {
    const of = (axis: AxisTransform) =>
        axis.straight || !axis.log ? "" : `${axis.log.base}:${axis.log.sign}`;
    return `${of(transform.x)}|${of(transform.y)}`;
}
