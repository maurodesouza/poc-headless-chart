// Map projections: longitude and latitude (degrees) to a plane, and back. The plane's units are
// the sphere's radius (y grows to the north); the layout fits the plane into the plot. Four
// projections cover the families the libraries offer: equirectangular (plate carrée), Mercator
// (web maps), Equal Earth (an equal-area world map, Šavrič, Patterson and Jenny, 2018) and
// orthographic (a globe). A rotation turns the sphere first: its centre longitude for the flat
// maps (the cut moves to the opposite meridian), its centre longitude and latitude for the globe.
// Formulas from the published definitions; nothing is copied from a library (AGENTS.md rule 6).

export type ProjectionKind =
    | "equirectangular"
    | "mercator"
    | "equal-earth"
    | "orthographic";

export interface ProjectionOptions {
    /** the view's centre, `[longitude, latitude]` in degrees (default `[0, 0]`) */
    readonly rotate?: readonly [number, number];
}

/** How the sphere is cut before it is flattened. */
export type ProjectionClip = "antimeridian" | "hemisphere";

export interface Projection {
    readonly kind: ProjectionKind;
    readonly rotate: readonly [number, number];
    /** a flat map cuts at the meridian opposite its centre; a globe hides its far hemisphere */
    readonly clip: ProjectionClip;
    /** the plane's bounds of the whole sphere: `[x0, y0, x1, y1]` */
    readonly bounds: readonly [number, number, number, number];
    /** a position (degrees) on the plane; null when the globe hides it */
    project(longitude: number, latitude: number): [number, number] | null;
    /** a plane point to a position (degrees); null off the map */
    invert(x: number, y: number): [number, number] | null;
    /** a rotated position (radians, longitude in [-π, π]) to the plane: no clip, no rotation */
    raw(lambda: number, phi: number): [number, number];
    /** a position (degrees) to the rotated sphere: `[x, y, z]`, x towards the view's centre */
    rotateVector(longitude: number, latitude: number): [number, number, number];
    /**
     * a position (degrees) to the rotated sphere's angles: `[lambda, phi]` (radians, lambda in
     * [-π, π]), what `raw` takes; without a latitude turn, a shift and no trigonometry
     */
    rotateAngles(longitude: number, latitude: number): [number, number];
}

const RAD = Math.PI / 180;
const HALF_PI = Math.PI / 2;
/** Mercator's latitude limit: the square world (y = ±π) */
const MERCATOR_LIMIT = Math.atan(Math.sinh(Math.PI));

// Equal Earth's polynomial coefficients
const A1 = 1.340264;
const A2 = -0.081106;
const A3 = 0.000893;
const A4 = 0.003796;
const M = Math.sqrt(3) / 2;

const equalEarthY = (theta: number) => {
    const t2 = theta * theta;
    const t6 = t2 * t2 * t2;
    return theta * (A1 + A2 * t2 + t6 * (A3 + A4 * t2));
};
const equalEarthSlope = (theta: number) => {
    const t2 = theta * theta;
    const t6 = t2 * t2 * t2;
    return A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2);
};

function rawOf(kind: ProjectionKind) {
    switch (kind) {
        case "equirectangular":
            return (lambda: number, phi: number): [number, number] => [
                lambda,
                phi,
            ];
        case "mercator":
            return (lambda: number, phi: number): [number, number] => {
                const clamped = Math.max(
                    -MERCATOR_LIMIT,
                    Math.min(MERCATOR_LIMIT, phi),
                );
                return [lambda, Math.log(Math.tan(Math.PI / 4 + clamped / 2))];
            };
        case "equal-earth":
            return (lambda: number, phi: number): [number, number] => {
                const theta = Math.asin(M * Math.sin(phi));
                return [
                    (2 * Math.sqrt(3) * lambda * Math.cos(theta)) /
                        (3 * equalEarthSlope(theta)),
                    equalEarthY(theta),
                ];
            };
        case "orthographic":
            return (lambda: number, phi: number): [number, number] => [
                Math.cos(phi) * Math.sin(lambda),
                Math.sin(phi),
            ];
    }
}

function rawInvertOf(kind: ProjectionKind) {
    switch (kind) {
        case "equirectangular":
            return (x: number, y: number): [number, number] | null =>
                Math.abs(x) <= Math.PI && Math.abs(y) <= HALF_PI
                    ? [x, y]
                    : null;
        case "mercator":
            return (x: number, y: number): [number, number] | null =>
                Math.abs(x) <= Math.PI && Math.abs(y) <= Math.PI
                    ? [x, 2 * Math.atan(Math.exp(y)) - HALF_PI]
                    : null;
        case "equal-earth":
            return (x: number, y: number): [number, number] | null => {
                let theta = y / A1;
                for (let i = 0; i < 12; i++) {
                    const delta =
                        (equalEarthY(theta) - y) / equalEarthSlope(theta);
                    theta -= delta;
                    if (Math.abs(delta) < 1e-12) break;
                }
                if (!(Math.abs(theta) <= Math.PI / 3 + 1e-9)) return null;
                const lambda =
                    (3 * x * equalEarthSlope(theta)) /
                    (2 * Math.sqrt(3) * Math.cos(theta));
                if (!(Math.abs(lambda) <= Math.PI + 1e-9)) return null;
                return [
                    lambda,
                    Math.asin(Math.max(-1, Math.min(1, Math.sin(theta) / M))),
                ];
            };
        case "orthographic":
            return (x: number, y: number): [number, number] | null => {
                const z2 = x * x + y * y;
                if (z2 > 1) return null;
                const depth = Math.sqrt(1 - z2);
                return [Math.atan2(x, depth), Math.asin(y)];
            };
    }
}

const wrap = (lambda: number) => {
    if (lambda > Math.PI) return lambda - 2 * Math.PI;
    if (lambda < -Math.PI) return lambda + 2 * Math.PI;
    return lambda;
};

/** Creates a projection. */
export function createProjection(
    kind: ProjectionKind,
    options: ProjectionOptions = {},
): Projection {
    const rotate = Object.freeze([
        options.rotate?.[0] ?? 0,
        options.rotate?.[1] ?? 0,
    ]) as readonly [number, number];
    const lambda0 = rotate[0] * RAD;
    const phi0 = rotate[1] * RAD;
    const cosPhi0 = Math.cos(phi0);
    const sinPhi0 = Math.sin(phi0);
    const raw = rawOf(kind);
    const rawInvert = rawInvertOf(kind);
    const clip: ProjectionClip =
        kind === "orthographic" ? "hemisphere" : "antimeridian";

    const rotateVector = (
        longitude: number,
        latitude: number,
    ): [number, number, number] => {
        const lambda = longitude * RAD - lambda0;
        const phi = latitude * RAD;
        const cosPhi = Math.cos(phi);
        const x = cosPhi * Math.cos(lambda);
        const y = cosPhi * Math.sin(lambda);
        const z = Math.sin(phi);
        // turn about the y axis so the centre's latitude comes to the equator
        return [x * cosPhi0 + z * sinPhi0, y, -x * sinPhi0 + z * cosPhi0];
    };

    const rotateAngles =
        phi0 === 0
            ? (longitude: number, latitude: number): [number, number] => {
                  let lambda = longitude * RAD - lambda0;
                  if (lambda > Math.PI) lambda -= 2 * Math.PI;
                  else if (lambda < -Math.PI) lambda += 2 * Math.PI;
                  return [lambda, latitude * RAD];
              }
            : (longitude: number, latitude: number): [number, number] => {
                  const [x, y, z] = rotateVector(longitude, latitude);
                  return [
                      Math.atan2(y, x),
                      Math.asin(Math.max(-1, Math.min(1, z))),
                  ];
              };

    let bounds: [number, number, number, number];
    if (kind === "orthographic") bounds = [-1, -1, 1, 1];
    else if (kind === "mercator")
        bounds = [-Math.PI, -Math.PI, Math.PI, Math.PI];
    else if (kind === "equirectangular")
        bounds = [-Math.PI, -HALF_PI, Math.PI, HALF_PI];
    else {
        const [right] = raw(Math.PI, 0);
        const [, top] = raw(0, HALF_PI);
        bounds = [-right, -top, right, top];
    }

    return Object.freeze({
        kind,
        rotate,
        clip,
        bounds: Object.freeze(bounds),
        raw,
        rotateVector,
        rotateAngles,
        project(longitude: number, latitude: number): [number, number] | null {
            if (!Number.isFinite(longitude) || !Number.isFinite(latitude))
                return null;
            if (kind === "orthographic") {
                const [x, y, z] = rotateVector(longitude, latitude);
                return x < 0 ? null : [y, z];
            }
            const [lambda, phi] = rotateAngles(longitude, latitude);
            return raw(lambda, phi);
        },
        invert(x: number, y: number): [number, number] | null {
            const rotated = rawInvert(x, y);
            if (!rotated) return null;
            const [lambda, phi] = rotated;
            const cosPhi = Math.cos(phi);
            const vx = cosPhi * Math.cos(lambda);
            const vy = cosPhi * Math.sin(lambda);
            const vz = Math.sin(phi);
            // undo the turn about the y axis, then the centre longitude
            const ux = vx * cosPhi0 - vz * sinPhi0;
            const uz = vx * sinPhi0 + vz * cosPhi0;
            return [
                wrap(Math.atan2(vy, ux) + lambda0) / RAD,
                Math.asin(Math.max(-1, Math.min(1, uz))) / RAD,
            ];
        },
    });
}
