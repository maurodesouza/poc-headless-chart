import { describe, expect, it } from "vitest";
import { createGeoIndex } from "../../src/geo/create-geo-index.ts";
import { createProjection } from "../../src/geo/create-projection.ts";
import type {
    GeoFeature,
    GeoGeometry,
    GeoPosition,
} from "../../src/geo/geo-json.ts";
import { geoPath } from "../../src/geo/geo-path.ts";
import { simplifyRing } from "../../src/geo/simplify-ring.ts";
import { inRings } from "../../src/marks/mark-hit.ts";

const RAD = Math.PI / 180;
const square = (lon: number, lat: number, size: number): GeoPosition[] => [
    [lon, lat],
    [lon + size, lat],
    [lon + size, lat + size],
    [lon, lat + size],
    [lon, lat],
];
const polygon = (...rings: GeoPosition[][]): GeoGeometry => ({
    type: "Polygon",
    coordinates: rings,
});
const feature = (geometry: GeoGeometry): GeoFeature => ({
    type: "Feature",
    geometry,
});

function ringArea(ring: Float64Array) {
    let area = 0;
    const count = ring.length / 2;
    for (let i = 0, j = count - 1; i < count; j = i++) {
        area +=
            (ring[2 * j] as number) * (ring[2 * i + 1] as number) -
            (ring[2 * i] as number) * (ring[2 * j + 1] as number);
    }
    return Math.abs(area) / 2;
}

describe("geoPath", () => {
    const flat = createProjection("equirectangular");

    it("projects a polygon with a hole: rings filled even-odd", () => {
        const rings = geoPath(
            polygon(square(0, 0, 30), square(10, 10, 10)),
            flat,
        );
        expect(rings).toHaveLength(2);
        expect(inRings(rings, 15 * RAD, 15 * RAD)).toBe(false);
        expect(inRings(rings, 5 * RAD, 5 * RAD)).toBe(true);
        expect(geoPath({ type: "Point", coordinates: [0, 0] }, flat)).toEqual(
            [],
        );
        expect(geoPath(null, flat)).toEqual([]);
    });

    it("cuts a ring across the antimeridian in two, each closed along the edge", () => {
        // 170°E to 170°W: 20° wide, across the cut
        const ring: GeoPosition[] = [
            [170, -10],
            [-170, -10],
            [-170, 10],
            [170, 10],
            [170, -10],
        ];
        const rings = geoPath(polygon(ring), flat);
        expect(rings).toHaveLength(2);
        for (const piece of rings) {
            const xs = Array.from(piece).filter((_, i) => i % 2 === 0);
            expect(Math.max(...xs.map(Math.abs))).toBeCloseTo(Math.PI, 9);
            // every piece on one side: no stroke across the map
            expect(xs.every((x) => x > 0) || xs.every((x) => x < 0)).toBe(true);
        }
        const total = rings.reduce((sum, piece) => sum + ringArea(piece), 0);
        expect(total).toBeCloseTo(20 * RAD * 20 * RAD, 9);
    });

    it("closes a ring around a pole it encloses (Antarctica)", () => {
        const ring: GeoPosition[] = [];
        for (let lon = -180; lon < 180; lon += 30) ring.push([lon + 15, -70]);
        ring.push(ring[0] as GeoPosition);
        const rings = geoPath(polygon(ring), flat);
        expect(rings).toHaveLength(1);
        const ys = Array.from(rings[0] as Float64Array).filter(
            (_, i) => i % 2 === 1,
        );
        expect(Math.min(...ys)).toBeCloseTo(-Math.PI / 2, 9);
        // a band from -90 to about -70 over the whole width
        expect(ringArea(rings[0] as Float64Array)).toBeGreaterThan(
            2 * Math.PI * 18 * RAD,
        );
    });

    it("moves the cut with the rotation: a Pacific-centred map keeps Fiji whole", () => {
        const pacific = createProjection("equirectangular", {
            rotate: [180, 0],
        });
        const ring: GeoPosition[] = [
            [170, -10],
            [-170, -10],
            [-170, 10],
            [170, 10],
            [170, -10],
        ];
        expect(geoPath(polygon(ring), pacific)).toHaveLength(1);
        // and cuts what lies on the Greenwich meridian
        expect(geoPath(polygon(square(-10, 0, 20)), pacific)).toHaveLength(2);
    });

    it("clips a globe's rings to the near hemisphere, closed along the horizon", () => {
        const globe = createProjection("orthographic");
        expect(geoPath(polygon(square(160, -10, 20)), globe)).toEqual([]);
        const rings = geoPath(polygon(square(60, -20, 60)), globe);
        expect(rings).toHaveLength(1);
        const piece = rings[0] as Float64Array;
        let onHorizon = 0;
        for (let i = 0; i < piece.length; i += 2) {
            const r = Math.hypot(piece[i] as number, piece[i + 1] as number);
            expect(r).toBeLessThanOrEqual(1 + 1e-9);
            if (r > 1 - 1e-9) onHorizon++;
        }
        expect(onHorizon).toBeGreaterThan(2);
    });
});

describe("simplifyRing", () => {
    it("drops the points within the tolerance, keeps small rings", () => {
        const circle = new Float64Array(2000);
        for (let i = 0; i < 1000; i++) {
            circle[2 * i] = Math.cos((i / 1000) * 2 * Math.PI);
            circle[2 * i + 1] = Math.sin((i / 1000) * 2 * Math.PI);
        }
        const coarse = simplifyRing(circle, 0.01);
        const fine = simplifyRing(circle, 0.0001);
        expect(coarse.length).toBeLessThan(80);
        expect(fine.length).toBeGreaterThan(coarse.length);
        const small = Float64Array.of(0, 0, 1, 0, 1, 1, 0, 0);
        expect(simplifyRing(small, 10)).toBe(small);
    });
});

describe("createGeoIndex", () => {
    const features = [
        feature(polygon(square(0, 0, 30), square(10, 10, 10))),
        feature(polygon(square(12, 12, 5))),
        feature({
            type: "MultiPolygon",
            coordinates: [[square(-60, -30, 10)], [square(100, 40, 10)]],
        }),
        { type: "Feature", geometry: null } as GeoFeature,
    ];
    const index = createGeoIndex(features);

    it("finds the feature a position falls in, holes and islands included", () => {
        expect(index.find(5, 5)).toBe(0);
        expect(index.find(19, 19)).toBe(-1);
        expect(index.find(14, 14)).toBe(1);
        expect(index.find(-55, -25)).toBe(2);
        expect(index.find(105, 45)).toBe(2);
        expect(index.find(-170, 80)).toBe(-1);
        expect(index.find(Number.NaN, 0)).toBe(-1);
    });

    it("tests only the rings of the position's cell", () => {
        index.find(105, 45);
        expect(index.tested()).toBe(1);
    });
});

describe("the world's countries (Natural Earth, from the datasets)", async () => {
    const { worldCountries } = await import("@poc/datasets");
    const { features } = worldCountries();
    const index = createGeoIndex(features as unknown as GeoFeature[]);
    const at = (lon: number, lat: number) => {
        const found = index.find(lon, lat);
        return found >= 0 ? features[found]?.id : undefined;
    };

    it("finds the country of a city, and the sea", () => {
        expect(at(2.35, 48.85)).toBe("FRA");
        expect(at(-43.2, -22.9)).toBe("BRA");
        expect(at(139.7, 35.7)).toBe("JPN");
        expect(at(-30, 30)).toBeUndefined();
    });

    it("draws every country on each projection, Antarctica around its pole", () => {
        for (const kind of [
            "equirectangular",
            "mercator",
            "equal-earth",
        ] as const) {
            const projection = createProjection(kind);
            for (const feature of features) {
                const rings = geoPath(
                    feature.geometry as GeoGeometry,
                    projection,
                );
                expect(rings.length).toBeGreaterThan(0);
                for (const ring of rings) {
                    for (let i = 0; i < ring.length; i += 2) {
                        expect(Math.abs(ring[i] as number)).toBeLessThanOrEqual(
                            projection.bounds[2] + 1e-9,
                        );
                    }
                }
            }
        }
        const south = createProjection("orthographic", { rotate: [0, -90] });
        const antarctica = features.find((feature) => feature.id === "ATA");
        expect(
            geoPath(antarctica?.geometry as GeoGeometry, south).length,
        ).toBeGreaterThan(0);
        const north = createProjection("orthographic", { rotate: [0, 90] });
        expect(geoPath(antarctica?.geometry as GeoGeometry, north)).toEqual([]);
    });
});
