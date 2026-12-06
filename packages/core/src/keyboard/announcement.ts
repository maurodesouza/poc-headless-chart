// Announcements as data: each focus, selection or keyboard viewport change becomes a record the
// app turns into a sentence with its own formatter (Intl for numbers and dates). The library
// writes no text (AGENTS.md rule 3).
import type { ChartData } from "../data/create-chart-data.ts";
import type { PointRef } from "../model/chart-types.ts";
import type { CommandEvent } from "../model/create-chart-model.ts";
import type { Range } from "../scale/range.ts";
import { seriesOrder } from "./series-order.ts";

/** What changed, for the app to say. */
export type ChartAnnouncement = AnnouncedChange & {
    /** the commit's meta: who made the change (`{ source: "keyboard" }`, or the app's own tag) */
    readonly meta: Readonly<Record<string, unknown>>;
};

/** The change itself, by kind. */
export type AnnouncedChange =
    | {
          /** a point got the keyboard focus */
          readonly kind: "focus";
          readonly seriesId: string;
          readonly index: number;
          /** its values */
          readonly x: number;
          readonly y: number;
          /** its place in the series, in x order: 1 to `count` */
          readonly position: number;
          readonly count: number;
          readonly selected: boolean;
          /** a layout's mark's other values (`{ share }`, `{ open, high, low, close }`) */
          readonly fields?: { readonly [name: string]: number };
          /** a hierarchy: the indexes of the point's ancestors, from the top */
          readonly path?: readonly number[];
      }
    | {
          /** the selection changed */
          readonly kind: "selection";
          /** how many points are selected now */
          readonly size: number;
          /** the point that was added last, with its values, if one was */
          readonly added?: PointRef & {
              readonly x: number;
              readonly y: number;
              readonly fields?: { readonly [name: string]: number };
          };
      }
    | {
          /** the keyboard zoomed or panned an axis */
          readonly kind: "viewport";
          readonly axisId: string;
          /** the shown domain; null when the whole extent is shown */
          readonly domain: Range | null;
      }
    | {
          /** the keyboard cleared something: the brush, or the focus */
          readonly kind: "clear";
          readonly what: "brush" | "focus";
      }
    | {
          /** a hierarchy was drilled into a node, or back to the whole tree (`point` null) */
          readonly kind: "drill";
          readonly point: PointRef | null;
          /** the node's ancestors' indexes, from the top */
          readonly path: readonly number[];
      }
    | {
          /** the keyboard turned, moved or zoomed the 3D camera */
          readonly kind: "camera";
          readonly yaw: number;
          readonly pitch: number;
          readonly distance: number;
      };

/** Turns an announcement into the app's text (the app's formatter, `Intl` and all). */
export type AnnounceFormatter = (announcement: ChartAnnouncement) => string;

/** The meta a keyboard command carries, so its commit is announced. */
export const KEYBOARD_META = Object.freeze({ source: "keyboard" });

const samePoint = (a: PointRef | null, b: PointRef | null) =>
    a === b ||
    (a !== null &&
        b !== null &&
        a.seriesId === b.seriesId &&
        a.index === b.index);

/** The announcement of a commit, or null when it changed nothing to announce. */
export function announcementOf(
    event: CommandEvent,
    data: ChartData,
    /** a layout's values of a point (its mark's `fields`) */
    fieldsOf?: (
        point: PointRef,
    ) => { readonly [name: string]: number } | undefined,
): ChartAnnouncement | null {
    const change = changeOf(event, data, fieldsOf);
    return change && { ...change, meta: event.meta };
}

function changeOf(
    event: CommandEvent,
    data: ChartData,
    fieldsOf:
        | ((point: PointRef) => { readonly [name: string]: number } | undefined)
        | undefined,
): AnnouncedChange | null {
    const { before, after } = event;
    if (event.transient) return null;
    const keyboard = event.meta.source === KEYBOARD_META.source;
    if (!samePoint(before.focusedPoint, after.focusedPoint)) {
        const point = after.focusedPoint;
        if (point) {
            const stored = data.get(point.seriesId);
            if (stored && point.index < stored.length) {
                const fields = fieldsOf?.(point);
                return {
                    ...(fields ? { fields } : {}),
                    kind: "focus",
                    seriesId: point.seriesId,
                    index: point.index,
                    x: stored.x[point.index] as number,
                    y: stored.y[point.index] as number,
                    position: seriesOrder(stored).rankOf(point.index) + 1,
                    count: stored.length,
                    selected: after.selection.some((entry) =>
                        samePoint(entry, point),
                    ),
                };
            }
        } else if (keyboard) {
            return { kind: "clear", what: "focus" };
        }
    }
    if (before.selection !== after.selection) {
        let added: PointRef | undefined;
        for (const point of after.selection) {
            if (!before.selection.some((entry) => samePoint(entry, point))) {
                added = point;
            }
        }
        const stored = added ? data.get(added.seriesId) : undefined;
        const fields = added ? fieldsOf?.(added) : undefined;
        return {
            kind: "selection",
            size: after.selection.length,
            ...(added && stored && added.index < stored.length
                ? {
                      added: {
                          seriesId: added.seriesId,
                          index: added.index,
                          x: stored.x[added.index] as number,
                          y: stored.y[added.index] as number,
                          ...(fields ? { fields } : {}),
                      },
                  }
                : {}),
        };
    }
    if (keyboard && before.brush && !after.brush) {
        return { kind: "clear", what: "brush" };
    }
    if (keyboard && before.viewport !== after.viewport) {
        const axisId =
            Object.keys(after.viewport).find(
                (id) => after.viewport[id] !== before.viewport[id],
            ) ??
            Object.keys(before.viewport).find((id) => !(id in after.viewport));
        if (axisId) {
            return {
                kind: "viewport",
                axisId,
                domain: after.viewport[axisId] ?? null,
            };
        }
    }
    return null;
}
