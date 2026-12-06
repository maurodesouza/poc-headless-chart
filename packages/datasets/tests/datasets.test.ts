import { describe, expect, it } from "vitest";
import { categorySeries } from "../src/categories/category-series.ts";
import { ohlcBars } from "../src/finance/ohlc-bars.ts";
import { geoPoints } from "../src/geo/geo-points.ts";
import {
    NATURAL_EARTH_VERSION,
    worldCountries,
} from "../src/geo/world-countries.ts";
import { communityGraph } from "../src/graph/community-graph.ts";
import { folderTree } from "../src/hierarchy/folder-tree.ts";
import { clusteredScatter } from "../src/scatter/clustered-scatter.ts";
import { randomWalk } from "../src/series/random-walk.ts";

describe("the dataset generator", () => {
    it("returns identical arrays for the same seed, and different ones for another", () => {
        const a = randomWalk({ points: 10_000, series: 3, seed: 7 });
        const b = randomWalk({ points: 10_000, series: 3, seed: 7 });
        const c = randomWalk({ points: 10_000, series: 3, seed: 8 });
        for (let s = 0; s < 3; s++) {
            expect(a[s]?.y).toEqual(b[s]?.y);
            expect(a[s]?.x).toEqual(b[s]?.x);
            expect(a[s]?.y).not.toEqual(c[s]?.y);
        }
        expect(
            clusteredScatter({ points: 5000, clusters: 6, seed: 1 }),
        ).toEqual(clusteredScatter({ points: 5000, clusters: 6, seed: 1 }));
        expect(categorySeries({ categories: 12, series: 3, seed: 2 })).toEqual(
            categorySeries({ categories: 12, series: 3, seed: 2 }),
        );
    });

    it("builds 1 M points × 3 series as typed arrays, x sorted and shared", () => {
        const series = randomWalk({ points: 1_000_000, series: 3, seed: 1 });
        expect(series).toHaveLength(3);
        for (const { x, y } of series) {
            expect(x).toBeInstanceOf(Float64Array);
            expect(y).toBeInstanceOf(Float64Array);
            expect(x.length).toBe(1_000_000);
            expect(y.length).toBe(1_000_000);
            expect(Number.isFinite(y[999_999])).toBe(true);
        }
        expect(series[0]?.x).toBe(series[1]?.x);
        const x = series[0]?.x ?? new Float64Array();
        for (let i = 1; i < x.length; i += 997) {
            expect(x[i]).toBeGreaterThan(x[i - 1] ?? Number.POSITIVE_INFINITY);
        }
    });

    it("builds 300 k scatter points with a category each", () => {
        const scatter = clusteredScatter({
            points: 300_000,
            clusters: 8,
            seed: 3,
        });
        expect(scatter.x.length).toBe(300_000);
        expect(scatter.category).toBeInstanceOf(Uint8Array);
        expect(Math.max(...scatter.category.subarray(0, 10_000))).toBeLessThan(
            8,
        );
    });

    it("builds the small set: 12 categories × 3 series", () => {
        const set = categorySeries({ categories: 12, series: 3, seed: 4 });
        expect(set.categories).toHaveLength(12);
        expect(new Set(set.categories).size).toBe(12);
        expect(set.values).toHaveLength(3);
        expect(set.values[0]?.length).toBe(12);
    });
});

describe("folderTree and communityGraph", () => {
    it("are deterministic, parents before children, links between known nodes", () => {
        const tree = folderTree({ seed: 3 });
        expect(folderTree({ seed: 3 })).toEqual(tree);
        const seen = new Set<string>();
        for (const row of tree) {
            if (row.parentId !== null)
                expect(seen.has(row.parentId)).toBe(true);
            seen.add(row.id);
        }
        expect(tree.some((row) => row.value !== undefined)).toBe(true);
        const graph = communityGraph({ nodes: 500, groups: 5 });
        expect(graph.nodes).toHaveLength(500);
        const ids = new Set(graph.nodes.map((node) => node.id));
        expect(
            graph.links.every(
                (link) => ids.has(link.source) && ids.has(link.target),
            ),
        ).toBe(true);
        expect(graph.links.length).toBeGreaterThanOrEqual(495);
    });
});

describe("ohlcBars", () => {
    it("are deterministic, highs over and lows under the bodies, weekends skipped", () => {
        const bars = ohlcBars({ bars: 2000, seed: 2 });
        expect(ohlcBars({ bars: 2000, seed: 2 }).y).toEqual(bars.y);
        for (let i = 0; i < 2000; i++) {
            const { open, high, low, time } = bars.fields;
            expect(high[i]).toBeGreaterThanOrEqual(
                Math.max(open[i] as number, bars.y[i] as number),
            );
            expect(low[i]).toBeLessThanOrEqual(
                Math.min(open[i] as number, bars.y[i] as number),
            );
            const weekday = new Date(time[i] as number).getUTCDay();
            expect(weekday === 0 || weekday === 6).toBe(false);
        }
    });
});

describe("worldCountries", () => {
    it("decodes Natural Earth's countries, every ring closed and in range", () => {
        const { features } = worldCountries();
        expect(NATURAL_EARTH_VERSION).toBe("5.1.2");
        expect(features).toHaveLength(177);
        expect(worldCountries()).toBe(worldCountries());
        const france = features.find((feature) => feature.id === "FRA");
        expect(france?.properties).toMatchObject({
            name: "France",
            continent: "Europe",
        });
        let rings = 0;
        for (const feature of features) {
            for (const polygon of feature.geometry.coordinates) {
                for (const ring of polygon) {
                    rings++;
                    expect(ring.length).toBeGreaterThanOrEqual(4);
                    expect(ring[0]).toEqual(ring.at(-1));
                    for (const [lon, lat] of ring) {
                        expect(Math.abs(lon)).toBeLessThanOrEqual(180);
                        expect(Math.abs(lat)).toBeLessThanOrEqual(90);
                    }
                }
            }
        }
        expect(rings).toBeGreaterThan(250);
    });
});

describe("geoPoints", () => {
    it("are deterministic and on the globe", () => {
        const points = geoPoints({ count: 5000, seed: 4 });
        expect(geoPoints({ count: 5000, seed: 4 }).x).toEqual(points.x);
        for (let i = 0; i < 5000; i++) {
            expect(Math.abs(points.x[i] as number)).toBeLessThanOrEqual(180);
            expect(Math.abs(points.y[i] as number)).toBeLessThanOrEqual(85);
            expect(points.size[i]).toBeGreaterThan(0);
        }
    });
});
