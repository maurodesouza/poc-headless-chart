// A map's geometry on a projection's plane, computed once per projection (a flat map: once; a
// globe: once per turn of its camera): each feature's rings, cut as the projection cuts, their
// bounds, and per zoom level their simplified copies. The sphere's outline and the graticule are
// here too: guides, drawn from the same plane.
import type { Projection } from "./create-projection.ts";
import type { GeoFeature } from "./geo-json.ts";
import { polygonsOf } from "./geo-json.ts";
import { geoPath } from "./geo-path.ts";
import { simplifyRing } from "./simplify-ring.ts";

const RAD = Math.PI / 180;
/** the graticule's and the outline's sampling step, degrees */
const SAMPLE = 2;

export interface GeoPlane {
    readonly projection: Projection;
    /** each feature's rings on the plane */
    readonly rings: readonly (readonly Float64Array[])[];
    /** each feature's bounds on the plane, `[x0, y0, x1, y1]` (NaN when nothing is drawn) */
    readonly bounds: Float64Array;
    /** every feature's bounds together */
    readonly extent: readonly [number, number, number, number];
    /** the rings simplified to `tolerance` plane units (cached by level) */
    simplified(
        level: number,
        tolerance: number,
    ): readonly (readonly Float64Array[])[];
    /** the sphere's outline: a flat map's edge, a globe's horizon */
    readonly outline: Float64Array;
    /** the graticule's lines, `[x0, y0, ...]` each */
    readonly graticule: readonly Float64Array[];
}

/** The largest outer ring's centroid of each feature, degrees (NaN for a feature without one). */
export function featureAnchors(features: readonly GeoFeature[]): Float64Array {
    const anchors = new Float64Array(features.length * 2).fill(Number.NaN);
    features.forEach((feature, index) => {
        let best = 0;
        for (const polygon of polygonsOf(feature.geometry)) {
            const ring = polygon[0];
            if (!ring) continue;
            let area = 0;
            let cx = 0;
            let cy = 0;
            const count = ring.length / 2;
            for (let i = 0, j = count - 1; i < count; j = i++) {
                const x0 = ring[2 * j] as number;
                const y0 = ring[2 * j + 1] as number;
                const x1 = ring[2 * i] as number;
                const y1 = ring[2 * i + 1] as number;
                const cross = x0 * y1 - x1 * y0;
                area += cross;
                cx += (x0 + x1) * cross;
                cy += (y0 + y1) * cross;
            }
            if (Math.abs(area) > best && area !== 0) {
                best = Math.abs(area);
                anchors[2 * index] = cx / (3 * area);
                anchors[2 * index + 1] = cy / (3 * area);
            }
        }
    });
    return anchors;
}

/** Samples a line of positions (degrees) onto the plane, split where it is cut or hidden. */
function sampleLine(
    projection: Projection,
    positions: readonly (readonly [number, number])[],
): Float64Array[] {
    const lines: Float64Array[] = [];
    let current: number[] = [];
    let previousLambda = Number.NaN;
    const flush = () => {
        if (current.length >= 4) lines.push(Float64Array.from(current));
        current = [];
    };
    for (const [longitude, latitude] of positions) {
        const [x, y, z] = projection.rotateVector(longitude, latitude);
        if (projection.clip === "hemisphere") {
            if (x < 0) {
                flush();
                continue;
            }
            current.push(y, z);
            continue;
        }
        const lambda = Math.atan2(y, x);
        if (Math.abs(lambda - previousLambda) > Math.PI) flush();
        previousLambda = lambda;
        const [px, py] = projection.raw(
            lambda,
            Math.asin(Math.max(-1, Math.min(1, z))),
        );
        current.push(px, py);
    }
    flush();
    return lines;
}

function graticuleOf(projection: Projection, step: number): Float64Array[] {
    if (!(step > 0)) return [];
    const lines: Float64Array[] = [];
    for (let longitude = -180; longitude < 180; longitude += step) {
        const positions: [number, number][] = [];
        for (
            let latitude = -90 + SAMPLE;
            latitude <= 90 - SAMPLE;
            latitude += SAMPLE
        )
            positions.push([longitude, latitude]);
        lines.push(...sampleLine(projection, positions));
    }
    for (let latitude = -90 + step; latitude < 90; latitude += step) {
        const positions: [number, number][] = [];
        for (let longitude = -180; longitude <= 180; longitude += SAMPLE)
            positions.push([longitude, latitude]);
        lines.push(...sampleLine(projection, positions));
    }
    return lines;
}

function outlineOf(projection: Projection): Float64Array {
    const points: number[] = [];
    if (projection.clip === "hemisphere") {
        for (let i = 0; i < 180; i++) {
            const angle = (i / 180) * 2 * Math.PI;
            points.push(Math.cos(angle), Math.sin(angle));
        }
        return Float64Array.from(points);
    }
    // the cut meridian's two sides, joined along the poles
    for (let latitude = -90; latitude <= 90; latitude += SAMPLE) {
        points.push(...projection.raw(Math.PI, latitude * RAD));
    }
    for (let longitude = 180; longitude >= -180; longitude -= SAMPLE) {
        points.push(...projection.raw(longitude * RAD, Math.PI / 2));
    }
    for (let latitude = 90; latitude >= -90; latitude -= SAMPLE) {
        points.push(...projection.raw(-Math.PI, latitude * RAD));
    }
    for (let longitude = -180; longitude <= 180; longitude += SAMPLE) {
        points.push(...projection.raw(longitude * RAD, -Math.PI / 2));
    }
    return Float64Array.from(points);
}

/** A map's geometry on a projection's plane. */
export function createGeoPlane(
    features: readonly GeoFeature[],
    projection: Projection,
    graticuleStep: number,
): GeoPlane {
    const rings = features.map((feature) =>
        geoPath(feature.geometry, projection),
    );
    const bounds = new Float64Array(features.length * 4).fill(Number.NaN);
    let ex0 = Number.POSITIVE_INFINITY;
    let ey0 = Number.POSITIVE_INFINITY;
    let ex1 = Number.NEGATIVE_INFINITY;
    let ey1 = Number.NEGATIVE_INFINITY;
    rings.forEach((featureRings, index) => {
        let x0 = Number.POSITIVE_INFINITY;
        let y0 = Number.POSITIVE_INFINITY;
        let x1 = Number.NEGATIVE_INFINITY;
        let y1 = Number.NEGATIVE_INFINITY;
        for (const ring of featureRings) {
            for (let i = 0; i < ring.length; i += 2) {
                const x = ring[i] as number;
                const y = ring[i + 1] as number;
                if (x < x0) x0 = x;
                if (x > x1) x1 = x;
                if (y < y0) y0 = y;
                if (y > y1) y1 = y;
            }
        }
        if (x0 > x1) return;
        bounds.set([x0, y0, x1, y1], index * 4);
        ex0 = Math.min(ex0, x0);
        ey0 = Math.min(ey0, y0);
        ex1 = Math.max(ex1, x1);
        ey1 = Math.max(ey1, y1);
    });
    const [bx0, by0, bx1, by1] = projection.bounds;
    const extent: readonly [number, number, number, number] =
        ex0 <= ex1 ? [ex0, ey0, ex1, ey1] : [bx0, by0, bx1, by1];
    const levels = new Map<number, readonly (readonly Float64Array[])[]>();
    let graticule: Float64Array[] | undefined;
    let outline: Float64Array | undefined;
    return {
        projection,
        rings,
        bounds,
        extent: Object.freeze(extent),
        simplified(level: number, tolerance: number) {
            let cached = levels.get(level);
            if (!cached) {
                cached = rings.map((featureRings) =>
                    featureRings.map((ring) => simplifyRing(ring, tolerance)),
                );
                levels.set(level, cached);
            }
            return cached;
        },
        get outline() {
            outline ??= outlineOf(projection);
            return outline;
        },
        get graticule() {
            graticule ??= graticuleOf(projection, graticuleStep);
            return graticule;
        },
    };
}
