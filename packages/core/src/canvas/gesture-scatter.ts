// Gesture steps of a big canvas scatter drawn from real points (Epic F, #32). Epic E drew them as
// the last picture stretched, or from density pyramid cells; past a few zoom steps both showed
// blocks far larger than a point. A step now reads the points in view through the scatter
// index's range query (`hit/create-scatter-index.ts`), and draws them at their true size into the
// same density grid the exact frame uses:
//
// - all of them when they fit the step's budget (deep zoom): the very grid of the exact frame,
//   so the very pixels (tested);
// - otherwise the points of sample level `k` or more (`sampleLevelOf`), `k` the least that brings
//   the points in view within the budget: a uniform sample, stable from one step to the next (a
//   point's level is fixed by its index), which costs the cells in view plus the drawn points,
//   since each cell holds its points in sample order.
//
// The index and its sample order are built in idle time after the first frame (`createStepCache`);
// until then the painter falls back to Epic E's steps.
import type { StoredSeries } from "../data/create-chart-data.ts";
import {
    createDensityAccumulator,
    type DensityAccumulator,
    type DensityGrid,
    type DensityScale,
    densityOf,
} from "../density/density-grid.ts";
import type { ChartView } from "../engine/engine-types.ts";
import { scatterIndexOf } from "../engine/hover-at.ts";
import { type IdleHost, runWhenIdle } from "../engine/run-when-idle.ts";
import {
    type CellBox,
    SAMPLE_GROUP_FLOOR,
    type SampleGroups,
    type ScatterCells,
    type ScatterIndex,
    sampleLevelOf,
} from "../hit/create-scatter-index.ts";
import type { ScatterPlan } from "./progressive-scatter.ts";

/** What a step drew. */
export interface ScatterStep {
    /** every point in view (`exact`), or a sample of them */
    readonly kind: "exact" | "sampled";
    readonly grid: DensityGrid;
    /** points the step went through (drawn, or clipped at the region's edge) */
    readonly points: number;
    /** the sample level (0: every point) */
    readonly level: number;
    /** the points in the view's cells (an upper bound of the points in view) */
    readonly inView: number;
}

/** A scale the step maps through and inverts (linear, time, log). */
interface StepScale extends DensityScale {
    invert(pixel: number): number;
}

/**
 * The index of each of the plan's series once built and in sample order, starting their
 * preparation in idle time otherwise; `ready` says whether steps can be drawn.
 */
export function createStepCache(
    host: IdleHost,
    /** called once the indexes of the series asked for are ready */
    onReady?: () => void,
) {
    let key: readonly StoredSeries[] = [];
    let ready = false;
    let cancel: (() => void) | undefined;
    const same = (plan: ScatterPlan) =>
        plan.series.length === key.length &&
        plan.series.every((entry, index) => entry.stored === key[index]);
    return {
        /** the series' indexes if prepared; starts preparing them otherwise */
        get(plan: ScatterPlan): readonly ScatterIndex[] | undefined {
            if (!same(plan)) {
                cancel?.();
                key = plan.series.map((entry) => entry.stored);
                const indexes = key.map((stored) => scatterIndexOf(stored));
                ready = indexes.every((index) => index.sampled);
                if (ready) onReady?.();
                cancel = ready
                    ? undefined
                    : runWhenIdle(host, (stop) => {
                          for (const index of indexes) {
                              if (!index.prepareSample(stop)) return false;
                          }
                          ready = true;
                          cancel = undefined;
                          onReady?.();
                          return true;
                      });
            }
            return ready
                ? key.map((stored) => scatterIndexOf(stored))
                : undefined;
        },
        destroy() {
            cancel?.();
            cancel = undefined;
            key = [];
            ready = false;
        },
    };
}

/** Adds the points `entries[from .. to)` of a series, as `addDensityValues` adds a run of them. */
function addEntries(
    target: DensityAccumulator,
    x: Float64Array,
    y: Float64Array,
    entries: Int32Array,
    from: number,
    to: number,
    xScale: DensityScale,
    yScale: DensityScale,
    level: number,
): void {
    const { grid, scaleX, scaleY, offsetX, offsetY } = target;
    const { width, height, count, top } = grid;
    for (let k = from; k < to; k++) {
        const i = entries[k] as number;
        const cx = Math.floor(
            Math.fround(xScale.map(x[i] as number)) * scaleX - offsetX,
        );
        const cy = Math.floor(
            Math.fround(yScale.map(y[i] as number)) * scaleY - offsetY,
        );
        if (!(cx >= 0 && cy >= 0 && cx < width && cy < height)) continue;
        const cell = cy * width + cx;
        const seen = count[cell] as number;
        if (seen === 0) target.occupied++;
        count[cell] = seen + 1;
        top[cell] = level;
    }
}

/** Adds the head of each cell of the box: its points of sample level `minimum` or more. */
function addSample(
    target: DensityAccumulator,
    x: Float64Array,
    y: Float64Array,
    cells: ScatterCells,
    box: CellBox,
    minimum: number,
    xScale: DensityScale,
    yScale: DensityScale,
    level: number,
): number {
    const { cellStart, entries, columns } = cells;
    const topLevel = cells.topLevel as Uint8Array;
    let added = 0;
    for (let row = box.fromRow; row <= box.toRow; row++) {
        const first = row * columns + box.fromColumn;
        const last = row * columns + box.toColumn;
        for (let cell = first; cell <= last; cell++) {
            // the cell's highest level first: most cells have nothing to draw
            if ((topLevel[cell] as number) < minimum) continue;
            const from = cellStart[cell] as number;
            const end = cellStart[cell + 1] as number;
            let to = from;
            while (
                to < end &&
                sampleLevelOf(entries[to] as number) >= minimum
            ) {
                to++;
            }
            addEntries(target, x, y, entries, from, to, xScale, yScale, level);
            added += to - from;
        }
    }
    return added;
}

/** The first position in `[from, to)` whose column is `column` or more (columns ascend). */
function firstColumn(
    columns: Uint16Array,
    from: number,
    to: number,
    column: number,
): number {
    let low = from;
    let high = to;
    while (low < high) {
        const middle = (low + high) >>> 1;
        if ((columns[middle] as number) < column) low = middle + 1;
        else high = middle;
    }
    return low;
}

/**
 * The stretches of each level group, from `minimum` up, that fall in the box's columns, and how
 * many points they hold together.
 */
function groupRanges(
    groups: SampleGroups,
    box: CellBox,
    minimum: number,
): { ranges: number[]; scanned: number } {
    const ranges: number[] = [];
    let scanned = 0;
    for (let j = minimum; j <= 31; j++) {
        const from = groups.start[j] as number;
        const to = groups.start[j + 1] as number;
        if (from === to) continue;
        const a = firstColumn(groups.column, from, to, box.fromColumn);
        const b = firstColumn(groups.column, a, to, box.toColumn + 1);
        if (a === b) continue;
        ranges.push(a, b);
        scanned += b - a;
    }
    return { ranges, scanned };
}

/** Adds the group points of the ranges whose y is within `[low, high]`. */
function addGroups(
    target: DensityAccumulator,
    groups: SampleGroups,
    ranges: readonly number[],
    low: number,
    high: number,
    xScale: DensityScale,
    yScale: DensityScale,
    level: number,
): number {
    const { grid, scaleX, scaleY, offsetX, offsetY } = target;
    const { width, height, count, top } = grid;
    const { x, y } = groups;
    let added = 0;
    for (let r = 0; r < ranges.length; r += 2) {
        const to = ranges[r + 1] as number;
        for (let k = ranges[r] as number; k < to; k++) {
            const vy = y[k] as number;
            if (!(vy >= low && vy <= high)) continue;
            added++;
            const cx = Math.floor(
                Math.fround(xScale.map(x[k] as number)) * scaleX - offsetX,
            );
            const cy = Math.floor(
                Math.fround(yScale.map(vy)) * scaleY - offsetY,
            );
            if (!(cx >= 0 && cy >= 0 && cx < width && cy < height)) continue;
            const cell = cy * width + cx;
            const seen = count[cell] as number;
            if (seen === 0) target.occupied++;
            count[cell] = seen + 1;
            top[cell] = level;
        }
    }
    return added;
}

/**
 * The step of a view: its points in the plan's region, all of them within `budget` points, or the
 * sample of the least level that is. `previous` (the last step's level) is kept while its sample
 * is still more than a quarter of the budget, so a pan does not flicker between two levels.
 * Undefined when a series' axis is a band or an index is not ready.
 */
export function scatterStep(
    view: ChartView,
    plan: ScatterPlan,
    indexes: readonly ScatterIndex[],
    scaleX: number,
    scaleY: number,
    budget: number,
    previous: number,
    reuse?: DensityGrid,
): ScatterStep | undefined {
    const axes: { x: StepScale; y: StepScale }[] = [];
    for (const series of view.series) {
        const x = view.axisBy[series.xAxisId]?.scale;
        const y = view.axisBy[series.yAxisId]?.scale;
        if (!x || !y || x.kind === "band" || y.kind === "band")
            return undefined;
        axes.push({ x, y });
    }
    if (axes.length !== plan.series.length) return undefined;
    // the region in CSS pixels, with a point's side of margin (a square overhanging the edge)
    const { region, size } = plan;
    const margin = size + 1;
    const left = region.x / scaleX - margin;
    const right = (region.x + region.width) / scaleX + margin;
    const upper = region.y / scaleY - margin;
    const lower = (region.y + region.height) / scaleY + margin;
    const boxes: (CellBox | undefined)[] = [];
    const yRanges: [number, number][] = [];
    let inView = 0;
    for (let s = 0; s < plan.series.length; s++) {
        const index = indexes[s];
        const axis = axes[s];
        if (!index?.sampled || !index.cells || !axis) return undefined;
        const y0 = axis.y.invert(upper);
        const y1 = axis.y.invert(lower);
        const box = index.cellsIn(
            axis.x.invert(left),
            axis.x.invert(right),
            y0,
            y1,
        );
        boxes.push(box);
        yRanges.push([Math.min(y0, y1), Math.max(y0, y1)]);
        if (box) inView += index.countIn(box);
    }
    let level = 0;
    if (inView > budget) {
        level = Math.min(
            31,
            Math.ceil(Math.log2(inView / Math.max(1, budget))),
        );
        // a coarser level still drawn while it keeps more than a quarter of the budget
        if (previous > level && inView / 2 ** previous >= budget / 4) {
            level = Math.min(31, previous);
        }
    }
    const target = createDensityAccumulator(
        region,
        scaleX,
        scaleY,
        size,
        reuse,
    );
    let points = 0;
    for (let s = 0; s < plan.series.length; s++) {
        const box = boxes[s];
        if (!box) continue;
        const { stored } = plan.series[s] as ScatterPlan["series"][number];
        const cells = (indexes[s] as ScatterIndex).cells as ScatterCells;
        const axis = axes[s] as { x: StepScale; y: StepScale };
        if (level === 0) {
            // every point of the box: each row's cells are one run of the entries
            const { cellStart, entries, columns } = cells;
            for (let row = box.fromRow; row <= box.toRow; row++) {
                const from = cellStart[
                    row * columns + box.fromColumn
                ] as number;
                const to = cellStart[
                    row * columns + box.toColumn + 1
                ] as number;
                addEntries(
                    target,
                    stored.x,
                    stored.y,
                    entries,
                    from,
                    to,
                    axis.x,
                    axis.y,
                    s + 1,
                );
                points += to - from;
            }
        } else {
            // a high level: its level groups, in order, while they hold few more points than the
            // box's (a view narrow in y reads the cells instead)
            const groups = cells.sample;
            if (groups && level >= SAMPLE_GROUP_FLOOR) {
                const { ranges, scanned } = groupRanges(groups, box, level);
                if (scanned <= 4 * Math.max(budget, 1)) {
                    const [low, high] = yRanges[s] as [number, number];
                    points += addGroups(
                        target,
                        groups,
                        ranges,
                        low,
                        high,
                        axis.x,
                        axis.y,
                        s + 1,
                    );
                    continue;
                }
            }
            points += addSample(
                target,
                stored.x,
                stored.y,
                cells,
                box,
                level,
                axis.x,
                axis.y,
                s + 1,
            );
        }
    }
    return {
        kind: level === 0 ? "exact" : "sampled",
        grid: densityOf(target),
        points,
        level,
        inView,
    };
}
