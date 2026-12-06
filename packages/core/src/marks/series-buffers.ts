// The cartesian series on the render pipeline (Epic G, #38): a scatter, line or area series' marks
// are buffers in data space that point at the data store's own arrays (no copy), made once per
// stored series; its axes' scales are the view transform. A zoom or a pan changes the transform
// only: the painters draw these columns through it (the canvas' density grid and gesture steps,
// WebGL's uniforms), and the hover reads the same columns through the scatter index. A bar
// series' rectangles depend on its band axis' layout (grouped or stacked bars in a band), so
// they are buffers in pixels, made again when an axis changes (tens to thousands of bars).
import type { StoredSeries } from "../data/create-chart-data.ts";
import type { BarRect } from "../geometry/bar-rects.ts";
import type { SeriesKind } from "../model/chart-types.ts";
import { createMarkBuffersBuilder } from "./create-mark-buffers-builder.ts";
import type { CircleRun, MarkBuffers, PolylineRun } from "./mark-buffers.ts";

const built = new WeakMap<StoredSeries, Map<string, MarkBuffers>>();

/**
 * The buffers of a scatter (a circle per point), line or area series (one polyline through every
 * point, gaps where a value is missing) in data space, made once per stored series. A circle's
 * radius and the line's width are 0: the look's (the app's tokens or paint function).
 */
export function seriesBuffers(
    seriesId: string,
    kind: SeriesKind,
    stored: StoredSeries,
): MarkBuffers {
    let byKind = built.get(stored);
    const key = `${kind}\u0000${seriesId}`;
    const known = byKind?.get(key);
    if (known) return known;
    const n = stored.length;
    const base = {
        length: kind === "scatter" ? n : 1,
        series: 0,
        index: 0,
        part: 0,
    };
    const run: CircleRun | PolylineRun =
        kind === "scatter"
            ? {
                  ...base,
                  kind: "circle",
                  cx: stored.x,
                  cy: stored.y,
                  r: 0,
                  anchorX: stored.x,
                  anchorY: stored.y,
                  value: stored.y,
              }
            : {
                  ...base,
                  kind: "polyline",
                  xs: stored.x,
                  ys: stored.y,
                  markStart: Uint32Array.of(0, n),
                  width: 0,
                  anchorX: n > 0 ? (stored.x[0] as number) : 0,
                  anchorY: n > 0 ? (stored.y[0] as number) : 0,
                  value: n > 0 ? (stored.y[0] as number) : 0,
              };
    const buffers: MarkBuffers = Object.freeze({
        runs: Object.freeze([Object.freeze(run)]),
        seriesIds: Object.freeze([seriesId]),
        parts: Object.freeze([]),
        count: run.length,
    });
    if (!byKind) {
        byKind = new Map();
        built.set(stored, byKind);
    }
    byKind.set(key, buffers);
    return buffers;
}

/** A bar series' rectangles as buffers, in pixels (the identity transform draws them). */
export function barBuffers(bars: readonly BarRect[]): MarkBuffers {
    const builder = createMarkBuffersBuilder();
    for (const bar of bars) {
        builder
            .mark(
                bar.seriesId,
                bar.index,
                bar.x + bar.width / 2,
                bar.y,
                bar.value,
            )
            .rect(bar.x, bar.y, bar.width, bar.height);
    }
    return builder.finish();
}
