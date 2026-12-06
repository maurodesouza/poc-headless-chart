// Keyboard navigation over a layout's points given as groups (a pie's slices, a radar's series,
// a heatmap's rows): the arrows walk a group, Down/Up move to the same place in the next or
// previous group, Home/End go to a group's ends, PageDown/PageUp jump a tenth of it.
import type { PointRef } from "../model/chart-types.ts";
import type { KeyAction } from "./keymap.ts";

const NAVIGATION = new Set<KeyAction>([
    "next-point",
    "previous-point",
    "next-series",
    "previous-series",
    "first-point",
    "last-point",
    "page-forward",
    "page-back",
]);

/**
 * The point a navigation key focuses in `groups`: a point, `null` to stay (an edge, nothing to
 * focus), or `undefined` for an action that is not navigation.
 */
export function navigateGroups(
    groups: readonly (readonly PointRef[])[],
    action: KeyAction,
    focused: PointRef | null,
): PointRef | null | undefined {
    if (!NAVIGATION.has(action)) return undefined;
    const filled = groups.filter((group) => group.length > 0);
    if (filled.length === 0) return null;
    let groupIndex = -1;
    let rank = -1;
    if (focused) {
        groupIndex = filled.findIndex((group) =>
            group.some(
                (point) =>
                    point.seriesId === focused.seriesId &&
                    point.index === focused.index,
            ),
        );
        if (groupIndex >= 0) {
            rank = (filled[groupIndex] as readonly PointRef[]).findIndex(
                (point) =>
                    point.seriesId === focused.seriesId &&
                    point.index === focused.index,
            );
        }
    }
    if (groupIndex < 0) {
        const first = filled[0] as readonly PointRef[];
        return action === "last-point"
            ? (first[first.length - 1] ?? null)
            : (first[0] ?? null);
    }
    const group = filled[groupIndex] as readonly PointRef[];
    const page = Math.max(1, Math.round(group.length / 10));
    const at = (next: number) =>
        next >= 0 && next < group.length ? (group[next] ?? null) : null;
    switch (action) {
        case "next-point":
            return at(rank + 1);
        case "previous-point":
            return at(rank - 1);
        case "first-point":
            return at(0);
        case "last-point":
            return at(group.length - 1);
        case "page-forward":
            return at(Math.min(group.length - 1, rank + page));
        case "page-back":
            return at(Math.max(0, rank - page));
        default: {
            const other =
                filled[groupIndex + (action === "next-series" ? 1 : -1)];
            if (!other) return null;
            return other[Math.min(rank, other.length - 1)] ?? null;
        }
    }
}
