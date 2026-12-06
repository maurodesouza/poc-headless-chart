// The per-series summaries the statistical layouts draw from, computed once per stored series
// (a data store replaces the object on `data.set`, so a WeakMap keyed by it never goes stale).
import type { StoredSeries } from "../data/create-chart-data.ts";
import {
    type DensityCurve,
    estimateDensity,
} from "../transform/estimate-density.ts";
import {
    type QuartileSummary,
    summarizeQuartiles,
} from "../transform/summarize-quartiles.ts";

const quartiles = new WeakMap<StoredSeries, QuartileSummary | null>();
const densities = new WeakMap<StoredSeries, DensityCurve>();
const extents = new WeakMap<
    StoredSeries,
    Map<string, readonly [number, number]>
>();

export function quartilesOf(stored: StoredSeries): QuartileSummary | undefined {
    let summary = quartiles.get(stored);
    if (summary === undefined) {
        summary = summarizeQuartiles(stored.y) ?? null;
        quartiles.set(stored, summary);
    }
    return summary ?? undefined;
}

export function densityOf(stored: StoredSeries): DensityCurve {
    let curve = densities.get(stored);
    if (!curve) {
        curve = estimateDensity(stored.y, { points: 48 });
        densities.set(stored, curve);
    }
    return curve;
}

/** The finite extent of a field (`"x"`, `"y"` or a named field), or undefined. */
export function fieldExtent(
    stored: StoredSeries,
    name: string,
): readonly [number, number] | undefined {
    let byName = extents.get(stored);
    if (!byName) {
        byName = new Map();
        extents.set(stored, byName);
    }
    const cached = byName.get(name);
    if (cached) return cached;
    const values =
        name === "x"
            ? stored.x
            : name === "y"
              ? stored.y
              : stored.fields?.[name];
    if (!values) return undefined;
    let low = Number.POSITIVE_INFINITY;
    let high = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < values.length; i++) {
        const value = values[i] as number;
        if (!Number.isFinite(value)) continue;
        if (value < low) low = value;
        if (value > high) high = value;
    }
    if (!(low <= high)) return undefined;
    const extent = [low, high] as const;
    byName.set(name, extent);
    return extent;
}
