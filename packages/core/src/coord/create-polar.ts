// The polar coordinate system: an angle scale and a radius scale around a centre. Angles are
// radians, clockwise from 12 o'clock; the radius scale is linear, or square-root so that a
// sector's area (a rose's petal) grows with its value.
import type { CoordinateSystem } from "./coordinate-system.ts";

export interface PolarOptions {
    readonly cx: number;
    readonly cy: number;
    /** the angle's values (`[0, n]` for n categories) and the angles they span */
    readonly angle: {
        readonly domain: readonly [number, number];
        readonly range: readonly [number, number];
    };
    /** the radius' values and the pixels they span (inner to outer) */
    readonly radius: {
        readonly domain: readonly [number, number];
        readonly range: readonly [number, number];
        /** `"sqrt"`: the radius grows with the square root of the value (default `"linear"`) */
        readonly kind?: "linear" | "sqrt";
    };
}

export interface PolarCoordinates extends CoordinateSystem {
    readonly kind: "polar";
    readonly cx: number;
    readonly cy: number;
    /** the angle (radians) of an angle value */
    angleOf(value: number): number;
    /** the radius (pixels) of a radius value, clamped to the range */
    radiusOf(value: number): number;
    /** the angle value of an angle (any turn), or NaN outside the range */
    angleValueOf(angle: number): number;
    /** the radius value of a radius in pixels */
    radiusValueOf(radius: number): number;
}

const TAU = Math.PI * 2;

/** A polar system. */
export function createPolar(options: PolarOptions): PolarCoordinates {
    const { cx, cy } = options;
    const [a0, a1] = options.angle.domain;
    const [t0, t1] = options.angle.range;
    const [r0, r1] = options.radius.domain;
    const [p0, p1] = options.radius.range;
    const sqrt = options.radius.kind === "sqrt";
    const fold = (value: number) =>
        sqrt ? Math.sign(value) * Math.sqrt(Math.abs(value)) : value;
    const f0 = fold(r0);
    const f1 = fold(r1);
    const angleSpan = a1 - a0 || 1;
    const radiusSpan = f1 - f0 || 1;

    const angleOf = (value: number) =>
        t0 + ((value - a0) / angleSpan) * (t1 - t0);
    const radiusOf = (value: number) => {
        const t = Math.max(0, Math.min(1, (fold(value) - f0) / radiusSpan));
        return p0 + t * (p1 - p0);
    };
    const angleValueOf = (angle: number) => {
        const sweep = t1 - t0;
        let offset = (((angle - t0) % TAU) + TAU) % TAU;
        if (sweep >= TAU - 1e-9) offset %= TAU;
        else if (offset > sweep) return Number.NaN;
        return a0 + (offset / (sweep || 1)) * angleSpan;
    };
    const radiusValueOf = (radius: number) => {
        const folded = f0 + ((radius - p0) / (p1 - p0 || 1)) * radiusSpan;
        return sqrt ? Math.sign(folded) * folded * folded : folded;
    };
    return Object.freeze({
        kind: "polar" as const,
        cx,
        cy,
        angleOf,
        radiusOf,
        angleValueOf,
        radiusValueOf,
        project: (a: number, b: number) => {
            const angle = angleOf(a);
            const radius = radiusOf(b);
            return [
                cx + radius * Math.sin(angle),
                cy - radius * Math.cos(angle),
            ] as const;
        },
        invert: (x: number, y: number) => {
            const raw = Math.atan2(x - cx, cy - y);
            const a = angleValueOf(raw < 0 ? raw + TAU : raw);
            if (Number.isNaN(a)) return null;
            return [a, radiusValueOf(Math.hypot(x - cx, y - cy))] as const;
        },
    });
}
