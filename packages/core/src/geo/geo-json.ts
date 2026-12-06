// The GeoJSON the geographic family reads (RFC 7946, the subset a map draws): the app gives it,
// the library never ships geometry (docs/decisions.md 47). Positions are [longitude, latitude] in
// degrees; a polygon's first ring is its outline and the next ones are its holes.

export type GeoPosition = readonly [number, number, ...number[]];

export type GeoGeometry =
    | { readonly type: "Point"; readonly coordinates: GeoPosition }
    | {
          readonly type: "MultiPoint";
          readonly coordinates: readonly GeoPosition[];
      }
    | {
          readonly type: "Polygon";
          readonly coordinates: readonly (readonly GeoPosition[])[];
      }
    | {
          readonly type: "MultiPolygon";
          readonly coordinates: readonly (readonly (readonly GeoPosition[])[])[];
      };

export interface GeoFeature {
    readonly type: "Feature";
    readonly id?: string | number;
    readonly geometry: GeoGeometry | null;
    readonly properties?: { readonly [name: string]: unknown } | null;
}

export interface GeoFeatureCollection {
    readonly type: "FeatureCollection";
    readonly features: readonly GeoFeature[];
}

/** A geometry's polygons, each a list of rings `[lon0, lat0, lon1, lat1, ...]` in degrees. */
export function polygonsOf(
    geometry: GeoGeometry | null,
): readonly (readonly Float64Array[])[] {
    if (!geometry) return [];
    const ringOf = (ring: readonly GeoPosition[]) => {
        const flat = new Float64Array(ring.length * 2);
        ring.forEach((position, i) => {
            flat[2 * i] = position[0];
            flat[2 * i + 1] = position[1];
        });
        return flat;
    };
    if (geometry.type === "Polygon") {
        return [geometry.coordinates.map(ringOf)];
    }
    if (geometry.type === "MultiPolygon") {
        return geometry.coordinates.map((polygon) => polygon.map(ringOf));
    }
    return [];
}
