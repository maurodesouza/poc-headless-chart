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
import type { LayoutView } from "./create-layout-view.ts";
import type { Guide, LayoutFrame, Mark } from "./mark.ts";
import {
    columnAt,
    indexAt,
    type MarkBuffers,
    type MarkRun,
} from "./mark-buffers.ts";
import { materializeMark } from "./materialize-mark.ts";

/** A layout view whose marks are buffers. */
export interface BufferView extends LayoutView {
    readonly buffers: MarkBuffers;
    /** the buffers' layout space to the element's pixels */
    readonly transform: ViewTransform;
    readonly index: BufferIndex;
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
}

interface Shared {
    readonly index: BufferIndex;
    byPoint?: Map<string, BufferMarkRef>;
    materialized: number;
}

const keyOf = (seriesId: string, index: number) => `${seriesId}\u0000${index}`;

function view(
    options: BufferViewOptions,
    transform: ViewTransform,
    shared: Shared,
): BufferView {
    const { buffers } = options;
    const slop = options.slop ?? 4;
    let all: readonly Mark[] | undefined;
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
        guides: options.guides ?? [],
        frame: options.frame,
        get marks() {
            if (!all) {
                const marks: Mark[] = [];
                let order = 0;
                for (const run of buffers.runs) {
                    for (let i = 0; i < run.length; i++, order++) {
                        marks.push(materialize({ run, i, order }));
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
            return ref ? materialize(ref) : null;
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
