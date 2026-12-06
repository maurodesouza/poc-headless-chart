// The squarified treemap: each parent's rectangle is split among its children, largest first, in
// rows laid along the shorter side, a row closed when adding the next child would make its worst
// aspect ratio worse. Written from the published algorithm's description (Bruls, Huizing and van
// Wijk, 2000); nothing copied (AGENTS.md rule 6).
import type { HierarchyTree } from "../hierarchy/hierarchy-data.ts";

export interface TreemapRect {
    readonly index: number;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    /** 1 for the top's children */
    readonly depth: number;
}

export interface TreemapOptions {
    /** the gap between siblings, pixels (default 1) */
    readonly padding?: number;
    /** the band kept at a parent's top for its label, pixels (default 0) */
    readonly paddingTop?: number;
    /** how many levels under the top to lay out (default: all) */
    readonly depth?: number;
}

/** A worst aspect ratio of a row of areas laid along a side of length `side`. */
function worst(row: readonly number[], side: number): number {
    let sum = 0;
    let max = 0;
    let min = Number.POSITIVE_INFINITY;
    for (const area of row) {
        sum += area;
        if (area > max) max = area;
        if (area < min) min = area;
    }
    if (sum === 0 || min === 0) return Number.POSITIVE_INFINITY;
    const s2 = side * side;
    const sum2 = sum * sum;
    return Math.max((s2 * max) / sum2, sum2 / (s2 * min));
}

/**
 * The rectangles of a tree's nodes under `top` (a node's index, or -1 for every root together),
 * inside a rectangle; parents before their children. Nodes of no value get no rectangle.
 */
export function layoutTreemap(
    tree: HierarchyTree,
    top: number,
    rect: {
        readonly x: number;
        readonly y: number;
        readonly width: number;
        readonly height: number;
    },
    options: TreemapOptions = {},
): TreemapRect[] {
    const padding = options.padding ?? 1;
    const paddingTop = options.paddingTop ?? 0;
    const maxDepth = options.depth ?? Number.POSITIVE_INFINITY;
    const out: TreemapRect[] = [];

    const split = (
        nodes: readonly number[],
        x: number,
        y: number,
        width: number,
        height: number,
        level: number,
        /** the parent's value: when it is more than its children's, they keep their share of it */
        whole: number,
    ) => {
        const items = nodes
            .filter((node) => (tree.sums[node] as number) > 0)
            .sort(
                (a, b) => (tree.sums[b] as number) - (tree.sums[a] as number),
            );
        let total = 0;
        for (const node of items) total += tree.sums[node] as number;
        if (items.length === 0 || total <= 0 || width <= 0 || height <= 0)
            return;
        const scale = (width * height) / Math.max(total, whole);
        let bx = x;
        let by = y;
        let bw = width;
        let bh = height;
        let start = 0;
        while (start < items.length) {
            const side = Math.min(bw, bh);
            const row: number[] = [];
            let end = start;
            while (end < items.length) {
                const area =
                    (tree.sums[items[end] as number] as number) * scale;
                const next = [...row, area];
                if (row.length > 0 && worst(next, side) > worst(row, side))
                    break;
                row.push(area);
                end++;
            }
            const rowArea = row.reduce((sum, area) => sum + area, 0);
            const horizontal = bw >= bh; // the row runs down the left side
            const thickness = side > 0 ? rowArea / side : 0;
            let offset = 0;
            for (let i = start; i < end; i++) {
                const node = items[i] as number;
                const length =
                    side > 0 ? (row[i - start] as number) / thickness : 0;
                const cell = horizontal
                    ? {
                          x: bx,
                          y: by + offset,
                          width: thickness,
                          height: length,
                      }
                    : {
                          x: bx + offset,
                          y: by,
                          width: length,
                          height: thickness,
                      };
                offset += length;
                place(node, cell, level);
            }
            if (horizontal) {
                bx += thickness;
                bw -= thickness;
            } else {
                by += thickness;
                bh -= thickness;
            }
            start = end;
        }
    };

    const place = (
        node: number,
        cell: { x: number; y: number; width: number; height: number },
        level: number,
    ) => {
        const half = padding / 2;
        const inner = {
            x: cell.x + half,
            y: cell.y + half,
            width: Math.max(0, cell.width - padding),
            height: Math.max(0, cell.height - padding),
        };
        out.push({ index: node, ...inner, depth: level });
        const kids = tree.children[node] as readonly number[];
        if (kids.length > 0 && level < maxDepth) {
            split(
                kids,
                inner.x,
                inner.y + paddingTop,
                inner.width,
                Math.max(0, inner.height - paddingTop),
                level + 1,
                tree.sums[node] as number,
            );
        }
    };

    split(
        top < 0 ? tree.roots : (tree.children[top] as readonly number[]),
        rect.x,
        rect.y,
        rect.width,
        rect.height,
        1,
        top < 0 ? 0 : (tree.sums[top] as number),
    );
    return out;
}
