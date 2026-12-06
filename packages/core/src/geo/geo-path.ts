// GeoJSON polygons to rings on a projection's plane. Each ring is turned with the projection's
// rotation, then cut: a flat map cuts it where it crosses the meridian opposite the centre (the
// antimeridian) and closes each piece along that edge, or around the pole a ring encloses
// (Antarctica); a globe clips it to the visible hemisphere and closes each piece along the
// horizon. The rings of a geometry are filled even-odd, so a hole stays a hole after the cut.

import type { Projection } from "./create-projection.ts";
import type { GeoGeometry } from "./geo-json.ts";
import { polygonsOf } from "./geo-json.ts";

/** The edge and horizon closures' step, radians */
const EDGE_STEP = (2 * Math.PI) / 180;

type Sink = number[];

function pushRaw(
    projection: Projection,
    sink: Sink,
    lambda: number,
    phi: number,
) {
    const [x, y] = projection.raw(lambda, phi);
    sink.push(x, y);
}

/** Points along the cut meridian (`side` ±1) from one latitude to another, ends excluded. */
function alongEdge(
    projection: Projection,
    sink: Sink,
    side: number,
    from: number,
    to: number,
) {
    const steps = Math.ceil(Math.abs(to - from) / EDGE_STEP);
    for (let i = 1; i < steps; i++) {
        pushRaw(
            projection,
            sink,
            side * Math.PI,
            from + ((to - from) * i) / steps,
        );
    }
}

interface Arc {
    readonly points: number[];
    readonly inSide: number;
    readonly inPhi: number;
    readonly outSide: number;
    readonly outPhi: number;
}

function cutAntimeridian(
    projection: Projection,
    ring: Float64Array,
): Float64Array[] {
    let count = ring.length / 2;
    // a closed ring repeats its first position: drop it, the cut works on the cycle
    if (
        count > 1 &&
        ring[0] === ring[2 * count - 2] &&
        ring[1] === ring[2 * count - 1]
    )
        count--;
    if (count < 3) return [];
    const lambdas = new Float64Array(count);
    const phis = new Float64Array(count);
    let latitudeSum = 0;
    for (let i = 0; i < count; i++) {
        const [x, y, z] = projection.rotateVector(
            ring[2 * i] as number,
            ring[2 * i + 1] as number,
        );
        lambdas[i] = Math.atan2(y, x);
        phis[i] = Math.asin(Math.max(-1, Math.min(1, z)));
        latitudeSum += phis[i] as number;
    }
    const crossings: number[] = [];
    for (let i = 0; i < count; i++) {
        const next = (i + 1) % count;
        if (
            Math.abs((lambdas[next] as number) - (lambdas[i] as number)) >
            Math.PI
        )
            crossings.push(i);
    }
    if (crossings.length === 0) {
        const out: number[] = [];
        for (let i = 0; i < count; i++)
            pushRaw(projection, out, lambdas[i] as number, phis[i] as number);
        return [Float64Array.from(out)];
    }
    // where the segment after vertex i meets the cut: its latitude and the side it leaves by
    const crossingAt = (i: number) => {
        const next = (i + 1) % count;
        const l0 = lambdas[i] as number;
        const side = l0 >= 0 ? 1 : -1;
        const l1 = (lambdas[next] as number) + side * 2 * Math.PI;
        // a segment along the cut itself (Antarctica's edge at ±180°) meets it at its start
        const t = l1 === l0 ? 0 : (side * Math.PI - l0) / (l1 - l0);
        const p0 = phis[i] as number;
        return {
            side,
            phi: p0 + t * ((phis[next] as number) - p0),
        };
    };
    const arcs: Arc[] = [];
    for (let c = 0; c < crossings.length; c++) {
        const start = crossings[c] as number;
        const end = crossings[(c + 1) % crossings.length] as number;
        const enter = crossingAt(start);
        const leave = crossingAt(end);
        const points: number[] = [];
        pushRaw(projection, points, -enter.side * Math.PI, enter.phi);
        let i = (start + 1) % count;
        for (;;) {
            pushRaw(
                projection,
                points,
                lambdas[i] as number,
                phis[i] as number,
            );
            if (i === end) break;
            i = (i + 1) % count;
        }
        pushRaw(projection, points, leave.side * Math.PI, leave.phi);
        arcs.push({
            points,
            inSide: -enter.side,
            inPhi: enter.phi,
            outSide: leave.side,
            outPhi: leave.phi,
        });
    }
    const pole = latitudeSum >= 0 ? Math.PI / 2 : -Math.PI / 2;
    return arcs.map((arc) => {
        const points = arc.points;
        if (arc.inSide === arc.outSide) {
            // back the way it came: close along the cut
            alongEdge(projection, points, arc.outSide, arc.outPhi, arc.inPhi);
        } else {
            // round the world: close around the pole the ring encloses
            alongEdge(projection, points, arc.outSide, arc.outPhi, pole);
            pushRaw(projection, points, arc.outSide * Math.PI, pole);
            const steps = Math.ceil((2 * Math.PI) / EDGE_STEP);
            for (let i = 1; i < steps; i++) {
                pushRaw(
                    projection,
                    points,
                    arc.outSide * Math.PI * (1 - (2 * i) / steps),
                    pole,
                );
            }
            pushRaw(projection, points, arc.inSide * Math.PI, pole);
            alongEdge(projection, points, arc.inSide, pole, arc.inPhi);
        }
        return Float64Array.from(points);
    });
}

function clipHemisphere(
    projection: Projection,
    ring: Float64Array,
): Float64Array[] {
    const count = ring.length / 2;
    if (count < 3) return [];
    const xs = new Float64Array(count);
    const ys = new Float64Array(count);
    const zs = new Float64Array(count);
    let first = -1;
    for (let i = 0; i < count; i++) {
        const [x, y, z] = projection.rotateVector(
            ring[2 * i] as number,
            ring[2 * i + 1] as number,
        );
        xs[i] = x;
        ys[i] = y;
        zs[i] = z;
        if (first < 0 && x >= 0) first = i;
    }
    if (first < 0) return [];
    const out: number[] = [];
    let exitAngle: number | null = null;
    const horizon = (i: number, j: number) => {
        // where the great-circle chord from i to j meets the plane x = 0, on the unit circle
        const xi = xs[i] as number;
        const t = xi / (xi - (xs[j] as number));
        const y =
            (ys[i] as number) + t * ((ys[j] as number) - (ys[i] as number));
        const z =
            (zs[i] as number) + t * ((zs[j] as number) - (zs[i] as number));
        return Math.atan2(z, y);
    };
    for (let k = 0; k <= count; k++) {
        const i = (first + k) % count;
        const visible = (xs[i] as number) >= 0;
        if (k > 0) {
            const previous = (first + k - 1) % count;
            const wasVisible = (xs[previous] as number) >= 0;
            if (wasVisible && !visible) {
                exitAngle = horizon(previous, i);
                out.push(Math.cos(exitAngle), Math.sin(exitAngle));
            } else if (!wasVisible && visible && exitAngle !== null) {
                const entry = horizon(previous, i);
                // along the horizon, the short way, from where the ring left to where it returns
                let sweep = entry - exitAngle;
                if (sweep > Math.PI) sweep -= 2 * Math.PI;
                if (sweep < -Math.PI) sweep += 2 * Math.PI;
                const steps = Math.ceil(Math.abs(sweep) / EDGE_STEP);
                for (let s = 1; s <= steps; s++) {
                    const angle = exitAngle + (sweep * s) / steps;
                    out.push(Math.cos(angle), Math.sin(angle));
                }
                exitAngle = null;
            }
        }
        if (visible && k < count) out.push(ys[i] as number, zs[i] as number);
    }
    return out.length >= 6 ? [Float64Array.from(out)] : [];
}

/** A ring (`[lon0, lat0, ...]`, degrees) on the projection's plane, cut as the projection cuts. */
export function projectRing(
    projection: Projection,
    ring: Float64Array,
): Float64Array[] {
    return projection.clip === "hemisphere"
        ? clipHemisphere(projection, ring)
        : cutAntimeridian(projection, ring);
}

/**
 * A geometry's rings on the projection's plane (`[x0, y0, x1, y1, ...]`, y to the north), to be
 * filled even-odd. Points and lines have none.
 */
export function geoPath(
    geometry: GeoGeometry | null,
    projection: Projection,
): Float64Array[] {
    const rings: Float64Array[] = [];
    for (const polygon of polygonsOf(geometry)) {
        for (const ring of polygon)
            rings.push(...projectRing(projection, ring));
    }
    return rings;
}
