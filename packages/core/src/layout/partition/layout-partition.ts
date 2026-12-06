// The partition layout (sunburst, icicle): each node gets a span of its parent's span in
// proportion to its value, and a band by its depth. Spans are in [0, 1]; the chart layout maps
// them to angles (a sunburst) or to one side of a rectangle (an icicle).
import type { HierarchyTree } from "../hierarchy/hierarchy-data.ts";

export interface PartitionCell {
    readonly index: number;
    /** the node's span, in [0, 1] of the top's */
    readonly from: number;
    readonly to: number;
    /** 1 for the top's children (the top itself, when it is a node, is 0) */
    readonly depth: number;
}

/**
 * The cells of the nodes under `top` (a node, drawn at depth 0, or -1 for every root together),
 * parents before children, down to `maxDepth` levels. Nodes of no value get no cell.
 */
export function layoutPartition(
    tree: HierarchyTree,
    top: number,
    maxDepth = Number.POSITIVE_INFINITY,
): PartitionCell[] {
    const out: PartitionCell[] = [];
    const visit = (
        nodes: readonly number[],
        from: number,
        to: number,
        level: number,
        /** the parent's value: when it is more than its children's, they keep their share of it */
        whole: number,
    ) => {
        let total = 0;
        for (const node of nodes)
            total += Math.max(0, tree.sums[node] as number);
        total = Math.max(total, whole);
        if (total <= 0 || level > maxDepth) return;
        let at = from;
        for (const node of nodes) {
            const value = Math.max(0, tree.sums[node] as number);
            if (value <= 0) continue;
            const span = ((to - from) * value) / total;
            out.push({ index: node, from: at, to: at + span, depth: level });
            visit(
                tree.children[node] as readonly number[],
                at,
                at + span,
                level + 1,
                value,
            );
            at += span;
        }
    };
    if (top >= 0) {
        out.push({ index: top, from: 0, to: 1, depth: 0 });
        visit(
            tree.children[top] as readonly number[],
            0,
            1,
            1,
            tree.sums[top] as number,
        );
    } else {
        visit(tree.roots, 0, 1, 1, 0);
    }
    return out;
}
