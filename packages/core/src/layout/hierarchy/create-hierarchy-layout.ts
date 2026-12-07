// The hierarchy family (Q8): a treemap (squarified), a sunburst or an icicle (partition), from a
// series whose rows are a tree (`hierarchyData`). Drilling (`hierarchy.drill`) shows a node as the
// root. Keyboard as a tree: Left/Right the siblings, Down the first child, Up the parent, +/- drill
// in and out; a double click drills into a node (or, on the centre, out). Announcements carry
// the node's path.

import type { KeymapEntry } from "../../keyboard/keymap.ts";
import { keymapOf } from "../../keyboard/keymap.ts";
import type {
    BufferLayout,
    ChartLayout,
    LayoutInput,
} from "../../marks/chart-layout.ts";
import { createMarkBuffersBuilder } from "../../marks/create-mark-buffers-builder.ts";
import type { LayoutFrame } from "../../marks/mark.ts";
import { emptyMarkBuffers } from "../../marks/mark-buffers.ts";
import type { PointRef } from "../../model/chart-types.ts";
import { layoutPartition } from "../partition/layout-partition.ts";
import { layoutTreemap } from "../treemap/layout-treemap.ts";
import { ancestorsOf } from "./ancestors-of.ts";
import { type HierarchyTree, hierarchyOf } from "./hierarchy-data.ts";
import { hierarchyDrill } from "./hierarchy-drill.ts";

export interface HierarchyLayoutOptions {
    /** a treemap's gap between siblings and a parent's label band, pixels (defaults 1 and 0) */
    readonly padding?: number;
    readonly paddingTop?: number;
    /** how many levels under the shown root to draw (default: all) */
    readonly depth?: number;
    /** pixels kept around a sunburst (default 8) */
    readonly margin?: number;
}

const TAU = Math.PI * 2;
const HIERARCHY_KINDS = new Set(["treemap", "sunburst", "icicle"]);

/** What the keyboard and announcements need of the last view. */
interface Drawn {
    readonly seriesId: string;
    readonly tree: HierarchyTree;
    readonly top: number;
    /** each drawn node's drawn children, in drawing order */
    readonly children: Map<number, number[]>;
    readonly topLevel: number[];
}

export function createHierarchyLayout(
    options: HierarchyLayoutOptions = {},
): ChartLayout {
    const margin = options.margin ?? 8;
    let drawn: Drawn | undefined;

    function buffers(input: LayoutInput): BufferLayout {
        const { plot } = input;
        const series = input.state.series.find(
            (entry) => !entry.hidden && HIERARCHY_KINDS.has(entry.kind),
        );
        const stored = series ? input.data.get(series.id) : undefined;
        const radius = Math.max(
            0,
            Math.min(plot.width, plot.height) / 2 - margin,
        );
        const frame: LayoutFrame = Object.freeze({
            ...plot,
            cx: plot.x + plot.width / 2,
            cy: plot.y + plot.height / 2,
            radius,
            innerRadius: 0,
        });
        if (!series || !stored) {
            drawn = undefined;
            return { buffers: emptyMarkBuffers(), frame };
        }
        const tree = hierarchyOf(stored);
        const drill = input.state.drill;
        const top =
            drill && drill.seriesId === series.id && drill.index < tree.size
                ? drill.index
                : -1;
        const total =
            top >= 0
                ? (tree.sums[top] as number)
                : tree.roots.reduce(
                      (sum, root) => sum + (tree.sums[root] as number),
                      0,
                  );
        const children = new Map<number, number[]>();
        const topLevel: number[] = [];
        const builder = createMarkBuffersBuilder();
        const note = (node: number, depth: number) => {
            // the top itself (a drilled sunburst's or icicle's centre) is not navigated
            if (depth === 0) return;
            if (depth === 1) topLevel.push(node);
            else {
                const parent = tree.parent[node] as number;
                const list = children.get(parent);
                if (list) list.push(node);
                else children.set(parent, [node]);
            }
        };
        const extrasOf = (node: number, depth: number) => ({
            depth,
            fields: {
                share: total > 0 ? (tree.sums[node] as number) / total : 0,
            },
        });

        if (series.kind === "treemap") {
            for (const cell of layoutTreemap(tree, top, plot, {
                ...(options.padding !== undefined
                    ? { padding: options.padding }
                    : {}),
                ...(options.paddingTop !== undefined
                    ? { paddingTop: options.paddingTop }
                    : {}),
                ...(options.depth !== undefined
                    ? { depth: options.depth }
                    : {}),
            })) {
                note(cell.index, cell.depth);
                builder
                    .mark(
                        series.id,
                        cell.index,
                        cell.x + cell.width / 2,
                        cell.y + cell.height / 2,
                        tree.sums[cell.index] as number,
                        extrasOf(cell.index, cell.depth),
                    )
                    .rect(cell.x, cell.y, cell.width, cell.height);
            }
        } else {
            const cells = layoutPartition(tree, top, options.depth);
            let levels = 0;
            for (const cell of cells) levels = Math.max(levels, cell.depth);
            const bands = levels + (top >= 0 ? 1 : 0);
            for (const cell of cells) {
                note(cell.index, cell.depth);
                const band = cell.depth - (top >= 0 ? 0 : 1);
                if (series.kind === "sunburst") {
                    const ring = radius / Math.max(1, bands);
                    const inner = band * ring;
                    const outer = inner + ring;
                    const start = cell.from * TAU;
                    const end = cell.to * TAU;
                    const middle = (start + end) / 2;
                    const anchor = cell.depth === 0 ? 0 : (inner + outer) / 2;
                    builder
                        .mark(
                            series.id,
                            cell.index,
                            frame.cx + anchor * Math.sin(middle),
                            frame.cy - anchor * Math.cos(middle),
                            tree.sums[cell.index] as number,
                            extrasOf(cell.index, cell.depth),
                        )
                        .arc(frame.cx, frame.cy, inner, outer, start, end);
                } else {
                    const column = plot.width / Math.max(1, bands);
                    const x = plot.x + band * column;
                    const y = plot.y + cell.from * plot.height;
                    const height = (cell.to - cell.from) * plot.height;
                    builder
                        .mark(
                            series.id,
                            cell.index,
                            x + column / 2,
                            y + height / 2,
                            tree.sums[cell.index] as number,
                            extrasOf(cell.index, cell.depth),
                        )
                        .rect(
                            x + 0.5,
                            y + 0.5,
                            Math.max(0, column - 1),
                            Math.max(0, height - 1),
                        );
                }
            }
        }
        drawn = { seriesId: series.id, tree, top, children, topLevel };
        return { buffers: builder.finish(), frame, slop: 0 };
    }

    const siblingsOf = (node: number): number[] => {
        if (!drawn) return [];
        if (drawn.topLevel.includes(node)) return drawn.topLevel;
        return drawn.children.get(drawn.tree.parent[node] as number) ?? [];
    };

    const layout: ChartLayout = {
        family: "hierarchy",
        commands: [hierarchyDrill],
        buffers,
        // a drill shows another node as the root: placed again
        layoutKey: (input) => [input.state.drill],
        keymap: (direction): readonly KeymapEntry[] =>
            keymapOf(
                direction,
                [
                    { key: "ArrowDown", action: "child" },
                    { key: "ArrowUp", action: "parent" },
                ],
                ["pan-forward", "pan-back", "page-forward", "page-back"],
            ),
        key: (context) => {
            if (!drawn) return null;
            const { seriesId, tree, top } = drawn;
            const focused =
                context.focused?.seriesId === seriesId
                    ? context.focused.index
                    : -1;
            const ref = (index: number | undefined): PointRef | null =>
                index === undefined ? null : { seriesId, index };
            if (context.action === "zoom-in") {
                if (
                    focused >= 0 &&
                    (tree.children[focused] as number[]).length > 0 &&
                    focused !== top
                ) {
                    context.run("hierarchy.drill", {
                        point: { seriesId, index: focused },
                    });
                }
                return null;
            }
            if (context.action === "zoom-out") {
                if (top >= 0) {
                    const parent = tree.parent[top] as number;
                    context.run("hierarchy.drill", {
                        point: parent >= 0 ? { seriesId, index: parent } : null,
                    });
                }
                return null;
            }
            if (focused < 0) {
                return [
                    "next-point",
                    "previous-point",
                    "first-point",
                    "last-point",
                    "child",
                ].includes(context.action)
                    ? ref(drawn.topLevel[0])
                    : undefined;
            }
            const siblings = siblingsOf(focused);
            const rank = siblings.indexOf(focused);
            switch (context.action) {
                case "next-point":
                    return ref(siblings[rank + 1]);
                case "previous-point":
                    return ref(siblings[rank - 1]);
                case "first-point":
                    return ref(siblings[0]);
                case "last-point":
                    return ref(siblings[siblings.length - 1]);
                case "child":
                    return ref(drawn.children.get(focused)?.[0]);
                case "parent": {
                    const parent = tree.parent[focused] as number;
                    return parent >= 0 && parent !== top ? ref(parent) : null;
                }
                default:
                    return undefined;
            }
        },
        announce: (event, data) => {
            const { before, after } = event;
            if (event.transient) return undefined;
            const series = after.series.find((entry) =>
                HIERARCHY_KINDS.has(entry.kind),
            );
            const stored = series ? data.get(series.id) : undefined;
            if (!series || !stored) return undefined;
            const tree = hierarchyOf(stored);
            if ((before.drill ?? null) !== (after.drill ?? null)) {
                const point = after.drill ?? null;
                return {
                    kind: "drill",
                    point,
                    path: point ? ancestorsOf(tree, point.index) : [],
                };
            }
            const point = after.focusedPoint;
            if (
                point &&
                point !== before.focusedPoint &&
                point.seriesId === series.id &&
                point.index < tree.size
            ) {
                const siblings = siblingsOf(point.index);
                const total =
                    drawn?.top !== undefined && drawn.top >= 0
                        ? (tree.sums[drawn.top] as number)
                        : tree.roots.reduce(
                              (sum, root) => sum + (tree.sums[root] as number),
                              0,
                          );
                return {
                    kind: "focus",
                    seriesId: point.seriesId,
                    index: point.index,
                    x: point.index,
                    y: tree.sums[point.index] as number,
                    position: siblings.indexOf(point.index) + 1,
                    count: siblings.length,
                    selected: after.selection.some(
                        (entry) =>
                            entry.seriesId === point.seriesId &&
                            entry.index === point.index,
                    ),
                    path: ancestorsOf(tree, point.index),
                    fields: {
                        share:
                            total > 0
                                ? (tree.sums[point.index] as number) / total
                                : 0,
                        children: (tree.children[point.index] as number[])
                            .length,
                    },
                };
            }
            return undefined;
        },
        activate: (context, mark) => {
            if (!drawn || !mark || mark.seriesId !== drawn.seriesId)
                return false;
            const { seriesId, tree, top } = drawn;
            if (mark.index === top) {
                const parent = tree.parent[top] as number;
                context.run("hierarchy.drill", {
                    point: parent >= 0 ? { seriesId, index: parent } : null,
                });
                return true;
            }
            // a leaf drills into its parent: the nearest node with children under the top
            const node =
                (tree.children[mark.index] as number[]).length > 0
                    ? mark.index
                    : (tree.parent[mark.index] as number);
            if (node < 0 || node === top) return false;
            context.run("hierarchy.drill", {
                point: { seriesId, index: node },
            });
            return true;
        },
    };
    return Object.freeze(layout);
}
