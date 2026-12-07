// A layout view over mark buffers (Epic G, #38): what the engine, the adapters and the headless
// parts read, with marks made only on demand. `hit` answers from one spatial index over the
// buffers; `markOf` from an identity map built on first use; `marks` (every mark as an object) is
// made only when read, for a renderer or a query that asks for all of them (the SVG renderer of a
// small chart). `withTransform` makes the view of another viewport over the same buffers, index
// and identity map: a pan or a zoom step builds nothing but the view object.
import {
    identityTransform,
    type ViewTransform,
} from "../coord/view-transform.ts";
import {
    type BufferIndex,
    type BufferMarkRef,
    createBufferIndex,
} from "../hit/create-buffer-index.ts";
import type { PointRef } from "../model/chart-types.ts";
import type { LayoutView } from "./layout-view.ts";
import type { Guide, LayoutFrame, Mark } from "./mark.ts";
import {
    columnAt,
    indexAt,
    type MarkBuffers,
    type MarkRun,
} from "./mark-buffers.ts";
import { shapeBounds } from "./mark-hit.ts";
import { mapShape, materializeMark } from "./materialize-mark.ts";

/** A layout view whose marks are buffers. */
export interface BufferView extends LayoutView {
    readonly buffers: MarkBuffers;
    /** the buffers' layout space to the element's pixels */
    readonly transform: ViewTransform;
    readonly index: BufferIndex;
    /** the layout's space (`BufferViewOptions.space`), when it names one */
    readonly space?: object;
    /**
     * every mark, also those a culled view leaves out of `marks` (`BufferViewOptions.cull`): what
     * `Chart.Marks` draws, so a pan of the picture at rest shows the marks coming into view
     */
    readonly allMarks: readonly Mark[];
    /** a mark of the buffers as an object, in this view's pixels */
    materialize(ref: BufferMarkRef): Mark;
    /** the marks whose bounds meet a pixel box (a brush, the marks in view for a11y), as objects */
    marksIn(left: number, top: number, right: number, bottom: number): Mark[];
    /** the same buffers under another transform (a viewport step: no layout, no new index) */
    withTransform(transform: ViewTransform): BufferView;
    /** the marks made as objects so far, by every view over these buffers (a report and a test) */
    materialized(): number;
}

export interface BufferViewOptions {
    readonly buffers: MarkBuffers;
    readonly transform?: ViewTransform;
    readonly guides?: readonly Guide[];
    readonly frame: LayoutFrame;
    /** how far from a thin mark a pixel still hits it; default 4 */
    readonly slop?: number;
    /** whether a mark answers a hit (default: every mark) */
    readonly hittable?: (run: MarkRun, i: number) => boolean;
    /**
     * `marks` lists only the marks whose bounds meet the frame (a map: the regions and places in
     * view, as its layout listed them before the pipeline); `markOf`, `hit` and the painters
     * still see every mark
     */
    readonly cull?: boolean;
    /**
     * the layout's space, when two of its layouts share one: the same object says that their
     * buffers are in the same units, so a picture of one maps onto the other by their transforms
     * (a plane map's outlines at another simplification level). During a gesture the SVG layers
     * keep the picture at rest under one transform across such layouts and draw the new one at
     * rest (Epic H)
     */
    readonly space?: object;
    /**
     * the point under a pixel when no mark of the index is: a family's own hit for the marks the
     * index leaves out (a map's regions, on their true geometry rather than their outlines)
     */
    readonly hitFallback?: (
        x: number,
        y: number,
        transform: ViewTransform,
    ) => PointRef | null;
}

interface Shared {
    readonly index: BufferIndex;
    byPoint?: PointLookup;
    materialized: number;
}

/**
 * Where each point's main mark is (its first in drawing order): a run with one series and
 * consecutive indexes answers by arithmetic, the others through a map per series built from
 * their marks. Built on first use, in time linear in the runs plus the marks of the mapped runs.
 */
interface PointLookup {
    /** the runs of one series and consecutive indexes, in drawing order */
    readonly direct: readonly {
        readonly run: MarkRun;
        readonly seriesId: string;
        readonly first: number;
        readonly order: number;
    }[];
    readonly mapped: Map<string, Map<number, BufferMarkRef>>;
}

/** past this many direct runs, they are mapped mark by mark too (a lookup scans them) */
const DIRECT_RUNS = 32;

function pointLookup(buffers: MarkBuffers): PointLookup {
    const runs = buffers.runs;
    let directCount = 0;
    for (const run of runs) {
        if (typeof run.series === "number" && typeof run.index === "number")
            directCount += 1;
    }
    const useDirect = directCount <= DIRECT_RUNS;
    const direct: PointLookup["direct"][number][] = [];
    const mapped = new Map<string, Map<number, BufferMarkRef>>();
    let order = 0;
    for (const run of runs) {
        if (
            useDirect &&
            typeof run.series === "number" &&
            typeof run.index === "number"
        ) {
            if (run.length > 0) {
                direct.push({
                    run,
                    seriesId: buffers.seriesIds[run.series] as string,
                    first: run.index,
                    order,
                });
            }
            order += run.length;
            continue;
        }
        for (let i = 0; i < run.length; i++, order++) {
            const seriesId = buffers.seriesIds[
                columnAt(run.series, i)
            ] as string;
            let byIndex = mapped.get(seriesId);
            if (!byIndex) {
                byIndex = new Map();
                mapped.set(seriesId, byIndex);
            }
            const index = indexAt(run, i);
            // the first mark of a point is its main one (a candle before its volume bar)
            if (!byIndex.has(index)) byIndex.set(index, { run, i, order });
        }
    }
    return { direct, mapped };
}

function lookUp(
    lookup: PointLookup,
    point: PointRef,
): BufferMarkRef | undefined {
    let found = lookup.mapped.get(point.seriesId)?.get(point.index);
    for (const entry of lookup.direct) {
        if (found && entry.order > found.order) break;
        const i = point.index - entry.first;
        if (
            entry.seriesId === point.seriesId &&
            Number.isInteger(i) &&
            i >= 0 &&
            i < entry.run.length
        ) {
            const order = entry.order + i;
            if (!found || order < found.order)
                found = { run: entry.run, i, order };
            break;
        }
    }
    return found;
}

const EMPTY_GUIDES: readonly Guide[] = Object.freeze([]);

/** A layout's guides in the element's pixels: mapped through the transform unless it is the identity. */
function mapGuides(
    guides: readonly Guide[],
    transform: ViewTransform,
): readonly Guide[] {
    if (transform === identityTransform() || guides.length === 0) return guides;
    return Object.freeze(
        guides.map((guide) =>
            Object.freeze({
                ...guide,
                shape: mapShape(guide.shape, transform),
                x: transform.x.map(guide.x),
                y: transform.y.map(guide.y),
            }),
        ),
    );
}

function view(
    options: BufferViewOptions,
    transform: ViewTransform,
    shared: Shared,
): BufferView {
    const { buffers } = options;
    const slop = options.slop ?? 4;
    const { frame } = options;
    const inFrame = (mark: Mark) => {
        const [left, top, right, bottom] = shapeBounds(mark.shape);
        return (
            right >= frame.x &&
            left <= frame.x + frame.width &&
            bottom >= frame.y &&
            top <= frame.y + frame.height
        );
    };
    let all: readonly Mark[] | undefined;
    let every: readonly Mark[] | undefined;
    let guides: readonly Guide[] | undefined;
    const materialize = (ref: BufferMarkRef) => {
        shared.materialized += 1;
        return materializeMark(buffers, ref.run, ref.i, transform);
    };
    const refOf = (point: PointRef) => {
        shared.byPoint ??= pointLookup(buffers);
        return lookUp(shared.byPoint, point);
    };
    const result: BufferView = {
        buffers,
        transform,
        index: shared.index,
        // the guides are in the layout's space too: they follow the transform (a map's graticule)
        get guides() {
            guides ??= mapGuides(options.guides ?? EMPTY_GUIDES, transform);
            return guides;
        },
        frame: options.frame,
        ...(options.space ? { space: options.space } : {}),
        get allMarks() {
            if (!options.cull) return this.marks;
            if (!every) {
                const marks: Mark[] = [];
                let order = 0;
                for (const run of buffers.runs) {
                    for (let i = 0; i < run.length; i++, order++) {
                        marks.push(materialize({ run, i, order }));
                    }
                }
                every = Object.freeze(marks);
            }
            return every;
        },
        get marks() {
            if (!all) {
                const marks: Mark[] = [];
                let order = 0;
                for (const run of buffers.runs) {
                    for (let i = 0; i < run.length; i++, order++) {
                        const mark = materialize({ run, i, order });
                        if (options.cull && !inFrame(mark)) continue;
                        marks.push(mark);
                    }
                }
                all = Object.freeze(marks);
            }
            return all;
        },
        markOf(point) {
            const ref = refOf(point);
            return ref ? materialize(ref) : undefined;
        },
        hit(x, y) {
            const ref = shared.index.hit(x, y, transform, slop);
            if (ref) return materialize(ref);
            const point = options.hitFallback?.(x, y, transform);
            if (!point) return null;
            const found = refOf(point);
            return found ? materialize(found) : null;
        },
        materialize,
        marksIn(left, top, right, bottom) {
            return shared.index
                .inBox(left, top, right, bottom, transform)
                .map(materialize);
        },
        withTransform(next) {
            return view(options, next, shared);
        },
        materialized: () => shared.materialized,
    };
    const frozen = Object.freeze(result);
    sharedOf.set(frozen, shared);
    return frozen;
}

const sharedOf = new WeakMap<BufferView, Shared>();
const hittableOf = new WeakMap<Shared, BufferViewOptions["hittable"]>();

/**
 * A view over mark buffers. Given the `previous` view of the same buffers (the same object) and
 * the same `hittable`, it keeps that view's index and point lookup: a layout that ran again
 * without new marks (a map's land at a new level, its points unchanged) builds neither again.
 */
export function createBufferView(
    options: BufferViewOptions,
    previous?: BufferView,
): BufferView {
    const kept = previous ? sharedOf.get(previous) : undefined;
    const shared: Shared =
        kept &&
        previous?.buffers === options.buffers &&
        hittableOf.get(kept) === options.hittable
            ? kept
            : {
                  index: createBufferIndex(
                      options.buffers,
                      options.hittable ? { hittable: options.hittable } : {},
                  ),
                  materialized: 0,
              };
    hittableOf.set(shared, options.hittable);
    return view(options, options.transform ?? identityTransform(), shared);
}

/** Whether a layout view is over buffers. */
export function isBufferView(view: LayoutView): view is BufferView {
    return (view as Partial<BufferView>).buffers !== undefined;
}

/**
 * Whether two buffer views place their marks in the same units: the same buffers, or the same
 * named space (`BufferViewOptions.space`). A picture of one maps onto the other by
 * `relativeTransform` of their transforms.
 */
export function sameLayoutSpace(a: BufferView, b: BufferView): boolean {
    return (
        a.buffers === b.buffers ||
        (a.space !== undefined && a.space === b.space)
    );
}
