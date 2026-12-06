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
     * the point under a pixel when no mark of the index is: a family's own hit for the marks the
     * index leaves out (a map's regions, on their true geometry rather than their outlines)
     */
    /**
     * `marks` lists only the marks whose bounds meet the frame (a map: the regions and places in
     * view, as its layout listed them before the pipeline); `markOf`, `hit` and the painters
     * still see every mark
     */
    readonly cull?: boolean;
    readonly hitFallback?: (
        x: number,
        y: number,
        transform: ViewTransform,
    ) => PointRef | null;
}

interface Shared {
    readonly index: BufferIndex;
    byPoint?: Map<string, BufferMarkRef>;
    materialized: number;
}

const keyOf = (seriesId: string, index: number) => `${seriesId}\u0000${index}`;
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
        if (!shared.byPoint) {
            const byPoint = new Map<string, BufferMarkRef>();
            let order = 0;
            for (const run of buffers.runs) {
                for (let i = 0; i < run.length; i++, order++) {
                    // the first mark of a point is its main one (a candle before its volume bar)
                    const key = keyOf(
                        buffers.seriesIds[columnAt(run.series, i)] as string,
                        indexAt(run, i),
                    );
                    if (!byPoint.has(key)) byPoint.set(key, { run, i, order });
                }
            }
            shared.byPoint = byPoint;
        }
        return shared.byPoint.get(keyOf(point.seriesId, point.index));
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
    return Object.freeze(result);
}

/** A view over mark buffers. */
export function createBufferView(options: BufferViewOptions): BufferView {
    return view(options, options.transform ?? identityTransform(), {
        index: createBufferIndex(
            options.buffers,
            options.hittable ? { hittable: options.hittable } : {},
        ),
        materialized: 0,
    });
}

/** Whether a layout view is over buffers. */
export function isBufferView(view: LayoutView): view is BufferView {
    return (view as Partial<BufferView>).buffers !== undefined;
}
