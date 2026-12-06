// Point-in-polygon on a spatial index: which feature a position falls in. The features' rings are
// bucketed by their bounds into a grid of cells (longitude and latitude), so a lookup tests the
// few rings of one cell, even-odd (a hole is outside), instead of every outline of the world.
import { inRings } from "../marks/mark-hit.ts";
import { type GeoFeature, polygonsOf } from "./geo-json.ts";

export interface GeoIndex {
    /** the index of the feature a position (degrees) falls in, or -1 */
    find(longitude: number, latitude: number): number;
    /** how many rings the last lookup tested (a report, for the tests) */
    tested(): number;
}

export interface GeoIndexOptions {
    /** the cells' size, degrees (default 5) */
    readonly cell?: number;
}

interface IndexedRing {
    readonly feature: number;
    readonly ring: Float64Array;
}

/** Indexes features' polygons for point-in-polygon lookups. */
export function createGeoIndex(
    features: readonly GeoFeature[],
    options: GeoIndexOptions = {},
): GeoIndex {
    const cell = options.cell ?? 5;
    const columns = Math.ceil(360 / cell);
    const rows = Math.ceil(180 / cell);
    const cells = new Map<number, IndexedRing[]>();
    const columnOf = (longitude: number) =>
        Math.max(
            0,
            Math.min(columns - 1, Math.floor((longitude + 180) / cell)),
        );
    const rowOf = (latitude: number) =>
        Math.max(0, Math.min(rows - 1, Math.floor((latitude + 90) / cell)));
    features.forEach((feature, index) => {
        for (const polygon of polygonsOf(feature.geometry)) {
            for (const ring of polygon) {
                let left = Number.POSITIVE_INFINITY;
                let right = Number.NEGATIVE_INFINITY;
                let bottom = Number.POSITIVE_INFINITY;
                let top = Number.NEGATIVE_INFINITY;
                for (let i = 0; i < ring.length; i += 2) {
                    const x = ring[i] as number;
                    const y = ring[i + 1] as number;
                    if (x < left) left = x;
                    if (x > right) right = x;
                    if (y < bottom) bottom = y;
                    if (y > top) top = y;
                }
                if (!Number.isFinite(left + right + top + bottom)) continue;
                const entry = { feature: index, ring };
                for (let c = columnOf(left); c <= columnOf(right); c++) {
                    for (let r = rowOf(bottom); r <= rowOf(top); r++) {
                        const key = c * rows + r;
                        const list = cells.get(key);
                        if (list) list.push(entry);
                        else cells.set(key, [entry]);
                    }
                }
            }
        }
    });
    let lastTested = 0;
    return Object.freeze({
        find(longitude: number, latitude: number) {
            lastTested = 0;
            if (!Number.isFinite(longitude) || !Number.isFinite(latitude))
                return -1;
            const list = cells.get(
                columnOf(longitude) * rows + rowOf(latitude),
            );
            if (!list) return -1;
            // even-odd per feature: an outline and its holes are rings of the same feature
            const parity = new Map<number, boolean>();
            for (const { feature, ring } of list) {
                lastTested++;
                if (inRings([ring], longitude, latitude)) {
                    parity.set(feature, !parity.get(feature));
                }
            }
            for (const [feature, inside] of parity) if (inside) return feature;
            return -1;
        },
        tested: () => lastTested,
    });
}
