// Points over the world's land for the map scenarios: clustered around the countries (each
// country's share of the points follows its population), with a size and a value each. Seeded:
// the same seed gives the same points.
import { random } from "../random/random.ts";
import { worldCountries } from "./world-countries.ts";

export interface GeoPointsData {
    /** longitude, latitude (degrees) */
    readonly x: Float64Array;
    readonly y: Float64Array;
    readonly size: Float64Array;
    readonly value: Float64Array;
}

export interface GeoPointsOptions {
    readonly count: number;
    readonly seed: number;
}

/** `count` points near the countries' outlines' centres, more where more people live. */
export function geoPoints(options: GeoPointsOptions): GeoPointsData {
    const { count, seed } = options;
    const source = random.create(seed);
    const centres = worldCountries().features.map((feature) => {
        // the centre of the largest polygon's points, spread over its extent
        let best: [number, number][] = [];
        for (const polygon of feature.geometry.coordinates) {
            const outline = polygon[0] ?? [];
            if (outline.length > best.length) best = outline;
        }
        let x0 = 180;
        let x1 = -180;
        let y0 = 90;
        let y1 = -90;
        for (const [lon, lat] of best) {
            x0 = Math.min(x0, lon);
            x1 = Math.max(x1, lon);
            y0 = Math.min(y0, lat);
            y1 = Math.max(y1, lat);
        }
        return {
            lon: (x0 + x1) / 2,
            lat: (y0 + y1) / 2,
            spreadX: Math.max(0.3, (x1 - x0) / 6),
            spreadY: Math.max(0.3, (y1 - y0) / 6),
            weight: Math.sqrt(Math.max(1, feature.properties.population)),
        };
    });
    const cumulative: number[] = [];
    let total = 0;
    for (const centre of centres) {
        total += centre.weight;
        cumulative.push(total);
    }
    const pick = (value: number) => {
        let low = 0;
        let high = cumulative.length - 1;
        while (low < high) {
            const middle = (low + high) >> 1;
            if ((cumulative[middle] as number) < value) low = middle + 1;
            else high = middle;
        }
        return centres[low] as (typeof centres)[number];
    };
    const x = new Float64Array(count);
    const y = new Float64Array(count);
    const size = new Float64Array(count);
    const value = new Float64Array(count);
    for (let i = 0; i < count; i++) {
        const centre = pick(source.next() * total);
        x[i] = Math.max(
            -180,
            Math.min(180, centre.lon + source.normal() * centre.spreadX),
        );
        y[i] = Math.max(
            -85,
            Math.min(85, centre.lat + source.normal() * centre.spreadY),
        );
        size[i] = Math.exp(source.normal() * 1.2);
        value[i] = Math.round(source.next() * 1000) / 10;
    }
    return { x, y, size, value };
}
