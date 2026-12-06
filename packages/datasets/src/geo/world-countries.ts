// The world's countries, as GeoJSON: Natural Earth's 1:110m Admin 0 countries (public domain,
// version in `NATURAL_EARTH_VERSION`), simplified to a hundredth of a degree. A map's geometry is
// the app's (the library ships none): the scenarios take it from here. Decoded once, on first use.
import {
    NATURAL_EARTH_VERSION,
    WORLD_COUNTRIES_DATA,
} from "./world-countries-data.ts";

export { NATURAL_EARTH_VERSION };

export interface CountryProperties {
    /** ISO 3166-1 alpha-3 (Natural Earth's ADM0_A3) */
    readonly id: string;
    readonly name: string;
    readonly continent: string;
    /** estimated population */
    readonly population: number;
    /** GDP, millions of US dollars */
    readonly gdp: number;
}

export interface CountryFeature {
    readonly type: "Feature";
    readonly id: string;
    readonly properties: CountryProperties;
    readonly geometry: {
        readonly type: "MultiPolygon";
        readonly coordinates: [number, number][][][];
    };
}

export interface CountryCollection {
    readonly type: "FeatureCollection";
    readonly features: readonly CountryFeature[];
}

const decodeRing = (text: string): [number, number][] => {
    const values = text.split(",").map(Number);
    const ring: [number, number][] = [];
    let x = 0;
    let y = 0;
    for (let i = 0; i + 1 < values.length; i += 2) {
        x += values[i] as number;
        y += values[i + 1] as number;
        ring.push([x / 100, y / 100]);
    }
    return ring;
};

let decoded: CountryCollection | undefined;

/** The world's countries (177), in Natural Earth's order. */
export function worldCountries(): CountryCollection {
    decoded ??= Object.freeze({
        type: "FeatureCollection" as const,
        features: Object.freeze(
            WORLD_COUNTRIES_DATA.split("\n").map((line): CountryFeature => {
                const [
                    id = "",
                    name = "",
                    continent = "",
                    population,
                    gdp,
                    rings = "",
                ] = line.split("\t");
                return {
                    type: "Feature",
                    id,
                    properties: {
                        id,
                        name,
                        continent,
                        population: Number(population),
                        gdp: Number(gdp),
                    },
                    geometry: {
                        type: "MultiPolygon",
                        coordinates: rings
                            .split("|")
                            .map((polygon) =>
                                polygon.split(";").map(decodeRing),
                            ),
                    },
                };
            }),
        ),
    });
    return decoded;
}
