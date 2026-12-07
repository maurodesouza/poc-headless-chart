// The app's looks of every mark of some buffers, resolved once per buffers and style function
// through one cursor (no `Mark` per mark): what every marks painter batches by (Epic G).
import type { Mark } from "./mark.ts";
import type { MarkBuffers } from "./mark-buffers.ts";
import type { MarkStyle } from "./mark-style.ts";
import { createMarkCursor } from "./materialize-mark.ts";

/** The app's looks of every mark: a table of looks, and each mark's (0: not drawn). */
export interface BufferLooks {
    readonly table: readonly MarkStyle[];
    /** by drawing order: 0 skips the mark, `k` draws it with `table[k - 1]` */
    readonly of: Uint32Array;
}

/**
 * Each mark's look from the app's style function, read through one cursor (no `Mark` per mark);
 * looks are told apart by identity, so a style function that returns few objects batches well.
 */
export function resolveLooks(
    buffers: MarkBuffers,
    style: (mark: Mark) => MarkStyle | null,
): BufferLooks {
    const table: MarkStyle[] = [];
    const known = new Map<MarkStyle, number>();
    const of = new Uint32Array(buffers.count);
    const cursor = createMarkCursor(buffers);
    let order = 0;
    for (const run of buffers.runs) {
        for (let i = 0; i < run.length; i++, order++) {
            const look = style(cursor.at(run, i));
            if (!look) continue;
            let key = known.get(look);
            if (key === undefined) {
                table.push(look);
                key = table.length;
                known.set(look, key);
            }
            of[order] = key;
        }
    }
    return { table, of };
}
