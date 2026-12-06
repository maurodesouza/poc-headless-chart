// The map scenarios' data, as app code: Natural Earth's countries (from @poc/datasets: the chart
// library ships no geometry), the order their names give the keyboard, and the GDP per person
// the choropleths colour by. The text is the app's.
import { type ChartData, createChartData } from "@poc/chart-react";
import type { GeoFeature } from "@poc/chart-react/geo";
import { worldCountries } from "@poc/datasets";

export const COUNTRIES = worldCountries().features;
export const FEATURES = COUNTRIES as unknown as readonly GeoFeature[];

/** The countries' indexes in their names' order (the keyboard's PageDown and PageUp). */
export const BY_NAME: readonly number[] = COUNTRIES.map(
    (_country, index) => index,
).sort((a, b) =>
    (COUNTRIES[a]?.properties.name ?? "").localeCompare(
        COUNTRIES[b]?.properties.name ?? "",
        "en",
    ),
);

/** GDP per person, US dollars (NaN without a population). */
export const GDP_PER_PERSON = Float64Array.from(COUNTRIES, (country) =>
    country.properties.population > 0
        ? (country.properties.gdp * 1e6) / country.properties.population
        : Number.NaN,
);

export const DOLLARS = new Intl.NumberFormat("en", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
});

/** The region series: point i is country i, its value the GDP per person. */
export function regionData(): ChartData {
    const data = createChartData();
    data.set("countries", {
        x: Float64Array.from(COUNTRIES, (_country, index) => index),
        y: GDP_PER_PERSON,
    });
    return data;
}

export const SEQ_FILLS = [
    "fill-seq-1",
    "fill-seq-2",
    "fill-seq-3",
    "fill-seq-4",
    "fill-seq-5",
    "fill-seq-6",
    "fill-seq-7",
    "fill-seq-8",
    "fill-seq-9",
] as const;

export const stepOf = (tone: number | undefined) =>
    Math.min(8, Math.max(0, Math.floor((tone ?? 0) * 9)));

/** The countries table: the data table a map is read from without the map. */
export const COUNTRY_TABLE = {
    caption: "GDP per person by country",
    columns: ["Country", "Continent", "GDP per person"],
    rows: BY_NAME.map((index) => {
        const country = COUNTRIES[index];
        const value = GDP_PER_PERSON[index] as number;
        return [
            country?.properties.name ?? "",
            country?.properties.continent ?? "",
            Number.isFinite(value) ? DOLLARS.format(value) : "no data",
        ];
    }),
} as const;
